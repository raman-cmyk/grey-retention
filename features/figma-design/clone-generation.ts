import { z } from 'zod'
import type { AgentDefinition } from '@/features/agents/runtime'
import type { AiImage } from '@/lib/providers/contracts'
import {
  blueprintSchema,
  type Blueprint,
  type Item
} from '@/features/email/design-engine/blueprint'
import {
  artworkSchema,
  artworksSchema,
  checkArtworks,
  type ArtworkDocument
} from './artwork'
import { assertExactLayout } from './exact-layout'
import type { ExactCloneInput } from './exact-clone'
import { sliceReference } from './clone-images'
import { CloneStages, cloneParallel } from './clone-loop'
import { cloneEngineVersion, cloneLimits, imageDigest } from './clone-quality'
import {
  cloneReferenceAnalyst,
  cloneSlotMapper,
  cloneCopyFitter,
  cloneSectionBuilder,
  cloneScenePlanner,
  cloneArtCritic,
  measuredElementSchema,
  type MeasuredCloneElement
} from './clone-generation-agents'

export type CloneAsk = <I, O>(
  definition: AgentDefinition<I, O>,
  input: I,
  key: string
) => Promise<O>
export type TextFitEvidence = {
  elementId: string
  textDigest: string
  fontDigest: string
  lineCount: number
  height: number
  fits: boolean
}
type GeneratedArt = {
  requestId: string
  variants: {
    assetId: string
    image: {
      mediaType: 'image/png' | 'image/jpeg' | 'image/webp'
      base64: string
    }
    integrity: { productId: string; score: number }[]
  }[]
}
export type CloneGenerationPorts = {
  ask: CloneAsk
  /** OCR/segmentation/DOM measurements from code, never model-proposed boxes. */
  measure: (sectionId: string, crop: Buffer) => Promise<MeasuredCloneElement[]>
  /** Real font files or loaded native Figma fonts; the receipt binds words and typography. */
  measureText: (
    slots: {
      element: MeasuredCloneElement
      text: string
      font: { family: string; weight: number; italic: boolean }
    }[]
  ) => Promise<TextFitEvidence[]>
  /** Generates only backdrops and composites immutable real product pixels last. */
  generateArt: (
    plan: z.infer<typeof cloneScenePlanner.output>,
    attempt: number,
    fixes: string[]
  ) => Promise<GeneratedArt>
  /** Stored generated art must join the owned inventory before a builder can use it. */
  generatedAsset: (assetId: string) => Promise<{ id: string; url: string }>
}
const measured = z.array(measuredElementSchema).max(1000)
const json = (value: unknown) => JSON.parse(JSON.stringify(value))
const picture = (png: Buffer): AiImage => ({
  mediaType: 'image/png',
  base64: png.toString('base64')
})
const textRoles = new Set([
  'nav_link',
  'eyebrow',
  'headline',
  'subheadline',
  'body',
  'price',
  'cta_button',
  'cta_text_link',
  'footer_text'
])
function nativePart(document: Blueprint, path: string) {
  const section = /^s(\d+)/.exec(path)
  if (!section) throw Error('clone_builder_invalid_part_path')
  let items = document.sections[Number(section[1])]?.items
  let current: Item | undefined,
    top = 0
  for (const token of path
    .slice(section[0].length)
    .matchAll(/\.([ic])(\d+)/g)) {
    const index = Number(token[2])
    if (token[1] === 'i') {
      if (!items || index >= items.length)
        throw Error('clone_builder_part_missing')
      top =
        items
          .slice(0, index)
          .reduce((y, item) => y + item.gapBefore + item.height, 0) +
        items[index].gapBefore
      current = items[index]
    } else {
      if (!current || current.type !== 'row' || !current.columns[index])
        throw Error('clone_builder_column_missing')
      items = current.columns[index].items
    }
  }
  if (!current || current.type === 'row')
    throw Error('clone_builder_part_missing')
  return {
    part: current,
    box: { x: current.x, y: top, width: current.width, height: current.height }
  }
}

/** Source-grounded stages, typed at each boundary; the caller supplies durable lease-bound checkpoints. */
export async function planStagedClone(
  input: ExactCloneInput,
  ports: CloneGenerationPorts,
  stages: CloneStages
) {
  const original = Buffer.from(input.original.base64, 'base64')
  const crops = await sliceReference(original, input.reference) // Before any model call.
  const elements = new Map<string, MeasuredCloneElement[]>()
  const analysis = await cloneParallel(crops, async (crop, index) => {
    const boxes = await stages.run(
      `measure:${crop.sectionId}`,
      { digest: crop.digest },
      measured,
      () => ports.measure(crop.sectionId, crop.png)
    )
    if (
      !boxes.length ||
      new Set(boxes.map((e) => e.id)).size !== boxes.length ||
      boxes.some((e) => e.confidence < 0.7)
    )
      throw Error('clone_measurement_incomplete:' + crop.sectionId)
    elements.set(crop.sectionId, boxes)
    const result = await stages.run(
      `analyse:${crop.sectionId}`,
      { digest: crop.digest, boxes },
      cloneReferenceAnalyst.output,
      () =>
        ports.ask(
          cloneReferenceAnalyst,
          {
            data: {
              sectionId: crop.sectionId,
              sectionBox: crop.box,
              elements: boxes
            },
            images: [
              picture(crop.png),
              ...[crops[index - 1], crops[index + 1]]
                .filter(Boolean)
                .map((c) => picture(c.png))
            ]
          },
          `analyse:${crop.sectionId}`
        )
    )
    if (
      result.sectionId !== crop.sectionId ||
      result.elements.length !== boxes.length ||
      new Set(result.elements.map((e) => e.id)).size !== boxes.length ||
      boxes.some((e) => !result.elements.some((a) => a.id === e.id)) ||
      result.missed.length ||
      result.unsupported.length
    )
      throw Error(
        'clone_analysis_needs_measurement_or_capability:' + crop.sectionId
      )
    return result
  })
  const allowed = input.archive.assets.filter((a) => a.active)
  const visualAssets =
    input.visuals?.flatMap((v) =>
      v.assets.filter((a) => a.available !== false).map((a) => a.url)
    ) ?? []
  const inventory = allowed.filter((a) => visualAssets.includes(a.url))
  const allIds = analysis.flatMap((a) =>
    a.elements.map((e) => `${a.sectionId}:${e.id}`)
  )
  const mapping = await stages.run(
    'map',
    { analysis, workspace: input.workspace, inventory, rules: input.rules },
    cloneSlotMapper.output,
    () =>
      ports.ask(
        cloneSlotMapper,
        {
          data: {
            analysis,
            inventory,
            workspace: input.workspace,
            rules: input.rules,
            copy: input.copy ?? null
          },
          images: (input.visuals ?? []).map((v) => v.image)
        },
        'map'
      )
  )
  const mappedIds = mapping.slots.map((s) => `${s.sectionId}:${s.elementId}`)
  if (
    new Set(mappedIds).size !== mappedIds.length ||
    allIds.some((id) => !mappedIds.includes(id)) ||
    mappedIds.some((id) => !allIds.includes(id))
  )
    throw Error('clone_slot_coverage')
  if (mapping.gaps.length) throw Error('clone_mapping_has_unresolved_gaps')
  for (const slot of mapping.slots) {
    const role = analysis
      .find((a) => a.sectionId === slot.sectionId)!
      .elements.find((e) => e.id === slot.elementId)!.role
    const asset = inventory.find((a) => a.id === slot.assetId)
    if (slot.source === 'BRAND_ASSET' && !asset)
      throw Error('clone_uninspected_asset')
    if (
      (role === 'icon_social' || role === 'icon_ui') &&
      !['ICON_SET', 'BUILD_FROM_SHAPES'].includes(slot.source)
    )
      throw Error('clone_product_in_icon_slot')
    if (
      slot.source.startsWith('GENERATE_') &&
      mapping.generationRequests.filter(
        (g) => g.sectionId === slot.sectionId && g.elementId === slot.elementId
      ).length !== 1
    )
      throw Error('clone_scene_request_missing')
  }
  const generated = new Map<string, { id: string; url: string }>()
  for (const request of mapping.generationRequests) {
    const crop = crops.find((c) => c.sectionId === request.sectionId)
    if (!crop) throw Error('clone_generation_unknown_section')
    const scene = await stages.run(
      `scene-plan:${request.id}`,
      { request, analysis, mapping },
      cloneScenePlanner.output,
      () =>
        ports.ask(
          cloneScenePlanner,
          {
            data: {
              request,
              analysis: analysis.find((a) => a.sectionId === request.sectionId),
              mapping,
              inventory
            },
            images: [picture(crop.png)]
          },
          `scene-plan:${request.id}`
        )
    )
    if (
      scene.requestId !== request.id ||
      scene.placements.some(
        (p) =>
          !request.productIds.includes(p.productId) ||
          !inventory.some((a) => a.id === p.assetId)
      )
    )
      throw Error('clone_scene_unknown_product_or_asset')
    let fixes: string[] = [],
      selected = false
    for (let attempt = 0; attempt <= cloneLimits.artRetries; attempt++) {
      // Receipts are persisted before another generation attempt; uncertain image calls pause.
      const variantsSchema = z.object({
        requestId: z.string(),
        variants: z
          .array(
            z.object({
              assetId: z.string(),
              image: z.object({
                mediaType: z.enum(['image/png', 'image/jpeg', 'image/webp']),
                base64: z.string().min(1)
              }),
              integrity: z.array(
                z.object({
                  productId: z.string(),
                  score: z.number().min(-1).max(1)
                })
              )
            })
          )
          .min(1)
          .max(3)
      })
      const variants = await stages.run(
        `scene:${request.id}:${attempt}`,
        { scene, fixes },
        variantsSchema,
        () => ports.generateArt(scene, attempt, fixes)
      )
      if (variants.requestId !== request.id)
        throw Error('clone_scene_receipt_mismatch')
      const critique = await stages.run(
        `art-review:${request.id}:${attempt}`,
        {
          scene,
          variants: variants.variants.map((v) => ({
            assetId: v.assetId,
            digest: imageDigest(Buffer.from(v.image.base64, 'base64')),
            integrity: v.integrity
          })),
          attempt
        },
        cloneArtCritic.output,
        () =>
          ports.ask(
            cloneArtCritic,
            {
              data: {
                scene,
                requestId: request.id,
                attempt,
                integrity: variants.variants.map((v) => v.integrity)
              },
              images: [
                picture(crop.png),
                ...variants.variants.map((v) => v.image)
              ]
            },
            `art-review:${request.id}:${attempt}`
          )
      )
      if (critique.requestId !== request.id)
        throw Error('clone_art_review_mismatch')
      if (critique.decision === 'PICK' && critique.variantIndex !== null) {
        const variant = variants.variants[critique.variantIndex],
          score = critique.scores.find(
            (s) => s.variantIndex === critique.variantIndex
          )
        if (
          !variant ||
          !score ||
          [
            score.concept,
            score.composition,
            score.products,
            score.finish,
            score.brandFit
          ].some((n) => n < 4) ||
          request.productIds.some(
            (product) =>
              variant.integrity.filter(
                (i) =>
                  i.productId === product &&
                  i.score >= cloneLimits.productIntegrity
              ).length !== 1
          )
        )
          throw Error('clone_art_integrity_or_quality_failed')
        generated.set(request.id, await ports.generatedAsset(variant.assetId))
        selected = true
        break
      }
      if (critique.decision === 'FLAG') break
      fixes = critique.fixes
    }
    if (!selected) throw Error('clone_art_requires_review:' + request.id)
  }
  const textSlots = analysis.flatMap((a) =>
    a.elements
      .filter((e) => textRoles.has(e.role))
      .map((e) => {
        const element = elements.get(a.sectionId)!.find((m) => m.id === e.id)!
        const font = mapping.fonts.find(
          (f) => f.sectionId === a.sectionId && f.elementId === e.id
        )
        if (!font || !input.workspace.fonts.includes(font.family))
          throw Error('clone_copy_brand_font_missing')
        return {
          sectionId: a.sectionId,
          elementId: e.id,
          role: e.role,
          referenceLines: e.lineCount,
          element,
          font: {
            family: font.family,
            weight: font.weight,
            italic: font.italic
          }
        }
      })
  )
  let copy: z.infer<typeof cloneCopyFitter.output> | null = null
  let feedback: TextFitEvidence[] = []
  for (let round = 0; round < 4; round++) {
    const prior: z.infer<typeof cloneCopyFitter.output> | null = copy
    const candidate: z.infer<typeof cloneCopyFitter.output> = await stages.run(
      `copy:${round}`,
      { textSlots, mapping, copy: input.copy, previous: prior, feedback },
      cloneCopyFitter.output,
      () =>
        ports.ask(
          cloneCopyFitter,
          {
            data: {
              textSlots,
              story: analysis.map((a) => ({
                sectionId: a.sectionId,
                purpose: a.purpose
              })),
              facts: mapping.facts,
              lockedCopy: input.copy,
              previous: prior,
              measureText: feedback
            },
            images: []
          },
          `copy:${round}`
        )
    )
    const keys = candidate.copy.map((c) => `${c.sectionId}:${c.elementId}`)
    if (
      new Set(keys).size !== keys.length ||
      keys.length !== textSlots.length ||
      textSlots.some((s) => !keys.includes(`${s.sectionId}:${s.elementId}`))
    )
      throw Error('clone_copy_coverage')
    if (prior)
      for (const c of prior.copy)
        if (
          feedback.some(
            (f) => f.elementId === `${c.sectionId}:${c.elementId}` && f.fits
          ) &&
          candidate.copy.find(
            (n) => n.sectionId === c.sectionId && n.elementId === c.elementId
          )?.text !== c.text
        )
          throw Error('clone_copy_changed_passing_slot')
    copy = candidate
    const requests = textSlots.map((slot) => ({
      element: { ...slot.element, id: `${slot.sectionId}:${slot.elementId}` },
      font: slot.font,
      text: candidate.copy.find(
        (c) => c.sectionId === slot.sectionId && c.elementId === slot.elementId
      )!.text
    }))
    const fitSchema = z.array(
      z.strictObject({
        elementId: z.string(),
        textDigest: z.string(),
        fontDigest: z.string(),
        lineCount: z.int().min(0),
        height: z.number().nonnegative(),
        fits: z.boolean()
      })
    )
    const measuredText = await stages.run(
      `measure-text:${round}`,
      requests,
      fitSchema,
      () => ports.measureText(requests)
    )
    feedback = textSlots.map((slot) => {
      const c = candidate.copy.find(
        (c) => c.sectionId === slot.sectionId && c.elementId === slot.elementId
      )!
      const evidence = measuredText.filter(
        (m) => m.elementId === `${slot.sectionId}:${slot.elementId}`
      )
      if (
        evidence.length !== 1 ||
        evidence[0].textDigest !== imageDigest(Buffer.from(c.text)) ||
        evidence[0].fontDigest !==
          imageDigest(Buffer.from(JSON.stringify(slot.font)))
      )
        throw Error('clone_text_measurement_receipt_mismatch')
      const actual = evidence[0],
        tolerance = slot.role === 'body' ? 1 : 0
      return {
        ...actual,
        fits:
          actual.fits &&
          actual.height <= slot.element.box.height &&
          Math.abs(actual.lineCount - slot.referenceLines) <= tolerance
      }
    })
    if (feedback.every((f) => f.fits)) break
    if (round === 3) throw Error('clone_copy_could_not_fit')
  }
  const owned = [
    ...allowed.map((a) => a.url),
    ...[...generated.values()].map((a) => a.url)
  ]
  const documents = await cloneParallel(
    input.reference.sections,
    async (section, index) => {
      const sectionId = 's' + section.ordinal
      const source = {
        ...input.reference,
        sections: [section],
        margin: {
          top: index === 0 ? input.reference.margin.top : 0,
          bottom:
            index === input.reference.sections.length - 1
              ? input.reference.margin.bottom
              : 0
        },
        bottom:
          index === input.reference.sections.length - 1
            ? input.reference.bottom
            : 0
      }
      const relevant = analysis.filter(
        (a) =>
          a.sectionId === sectionId ||
          (index === 0 && a.sectionId === 'header') ||
          (index === input.reference.sections.length - 1 &&
            a.sectionId === 'footer')
      )
      const data = {
        sectionId,
        source,
        elements: relevant.flatMap((a) => elements.get(a.sectionId)!),
        analysis: relevant,
        mapping,
        copy,
        generated: [...generated.entries()],
        layerBudget: Math.min(
          60,
          Math.floor(250 / input.reference.sections.length)
        ),
        outputSchema: {
          blueprint: z.toJSONSchema(blueprintSchema),
          artworks: z.toJSONSchema(artworksSchema),
          artwork: z.toJSONSchema(artworkSchema)
        }
      }
      const result = await stages.run(
        `build:${sectionId}`,
        json(data),
        cloneSectionBuilder.output,
        () =>
          ports.ask(
            cloneSectionBuilder,
            {
              data,
              images: [
                picture(crops.find((c) => c.sectionId === sectionId)!.png)
              ]
            },
            `build:${sectionId}`
          )
      )
      if (result.sectionId !== sectionId)
        throw Error('clone_build_wrong_section')
      const raw = JSON.parse(result.documentJson)
      const document: ArtworkDocument = blueprintSchema.parse(raw.blueprint)
      document.artworks = checkArtworks(document, raw.artworks, owned)
      assertExactLayout(source, document, owned)
      const expected = data.elements.map((e) => e.id)
      if (
        result.elementMap.length !== expected.length ||
        new Set(result.elementMap.map((e) => e.elementId)).size !==
          expected.length ||
        expected.some(
          (id) => !result.elementMap.some((e) => e.elementId === id)
        )
      )
        throw Error('clone_builder_element_coverage')
      const used = new Set<string>()
      for (const link of result.elementMap) {
        const element = data.elements.find((e) => e.id === link.elementId)!
        const localPath = element.path.replace(/^s\d+/, 's0')
        if (link.path !== localPath)
          throw Error('clone_builder_changed_element_slot')
        if (link.layerIndex !== null) {
          const layer = document.artworks?.find((a) => a.path === link.path)
            ?.layers[link.layerIndex]
          const identity = link.path + ':' + link.layerIndex
          if (!layer || used.has(identity))
            throw Error('clone_builder_missing_or_shared_layer')
          used.add(identity)
          if (
            ['x', 'y', 'width', 'height'].some(
              (key) => Math.abs(layer[key as 'x'] - element.box[key as 'x']) > 1
            ) ||
            Math.abs(layer.rotation - element.rotation) > 1
          )
            throw Error('clone_builder_changed_measured_box')
          if (
            layer.type === 'text' &&
            element.fontSize &&
            Math.abs(layer.font.size - element.fontSize) > 1
          )
            throw Error('clone_builder_changed_font_size')
        } else {
          const actual = nativePart(document, link.path)
          if (
            ['x', 'y', 'width', 'height'].some(
              (key) =>
                Math.abs(actual.box[key as 'x'] - element.box[key as 'x']) > 1
            )
          )
            throw Error('clone_builder_changed_measured_box')
        }
      }
      if (
        (document.artworks ?? []).some((a) =>
          a.layers.some((_, i) => !used.has(a.path + ':' + i))
        )
      )
        throw Error('clone_builder_unmapped_extra_layer')
      if (
        (document.artworks ?? []).reduce((n, a) => n + a.layers.length, 0) >
        data.layerBudget
      )
        throw Error('clone_section_layer_budget')
      return document
    }
  )
  const document: ArtworkDocument = {
    ...input.reference,
    sections: documents.flatMap((d) => d.sections),
    artworks: documents.flatMap((d, index) =>
      (d.artworks ?? []).map((a) => ({
        ...a,
        path: a.path.replace(/^s0/, 's' + index)
      }))
    )
  }
  document.artworks = checkArtworks(document, document.artworks, owned)
  assertExactLayout(input.reference, document, owned)
  return {
    document,
    analysis,
    mapping,
    copy: copy!,
    generated: [...generated.values()],
    textMeasurements: feedback,
    version: cloneEngineVersion
  }
}
