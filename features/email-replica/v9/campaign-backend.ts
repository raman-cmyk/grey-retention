import 'server-only'
import { createHash } from 'node:crypto'
import sharp from 'sharp'
import { SupabaseBudgetLedger } from '@/features/ai/budget-ledger'
import { checkCopy } from '@/features/copy-qa/check'
import { hardProblems } from '@/features/email-build/hard-checks'
import { emailLinks } from '@/features/release-qa/checks'
import { imageRefs } from '@/features/inbox/images'
import { previewFooterTags } from '@/features/blocks/klaviyo-tags'
import type { CampaignDb } from '../campaign-store'
import type { ReferenceCampaign } from '../campaign-contract'
import type { ReplicaDesign } from '../contracts'
import { referenceDesignBudgetGroup } from '../budget'
import { cropV9Asset, rasterizeV9Vector } from './asset-raster'
import { captureV9Html } from './browser'
import { compileV9Email } from './compile'
import { positionIssues } from './geometry'
import { generateV9Image, type NanoBananaImage } from './nano-banana'
import { v9ProofImages } from './proof-images'
import { cutV9Section } from './raster'
import { redrawV9Section } from './redraw'
import {
  v9ImageBytes,
  visionImage,
  type V9PreparedCampaign
} from './campaign-input'
import { V9CampaignStorage } from './campaign-storage'
import type { V9Backend, V9ProvenMap } from './run'
import type { V9Section } from './contracts'

const jsonHash = (value: unknown) =>
  createHash('sha256').update(JSON.stringify(value)).digest('hex')
type AssetMap = {
  slots: Record<
    string,
    { url: string; product?: string; width: number; height: number }
  >
  vectors: Record<string, string>
}
type Artifact = {
  draft: ReplicaDesign
  preview: string
  limitations: string[]
  rendered: Awaited<ReturnType<V9Backend['render']>>
}
type CropRequest = {
  box: V9Section['image_slots'][number]['box_px']
  crop?: { x: number; y: number; w: number; h: number } | null
  mask?: { kind: 'path'; d: string }
}

async function prepareOwnedPhoto(bytes: Buffer, request: CropRequest) {
  const image = await sharp(bytes, { limitInputPixels: 60000000 })
    .autoOrient()
    .png()
    .toBuffer({ resolveWithObject: true })
  if (!request.crop) {
    // Keep the whole image, including label text and printed callouts.
    return sharp(image.data)
      .resize(Math.round(request.box.w * 3), Math.round(request.box.h * 3), {
        fit: 'contain',
        background: '#00000000'
      })
      .png()
      .toBuffer()
  }
  const crop = request.crop
  const left = Math.max(0, Math.round(crop.x))
  const top = Math.max(0, Math.round(crop.y))
  const width = Math.min(image.info.width - left, Math.round(crop.w))
  const height = Math.min(image.info.height - top, Math.round(crop.h))
  if (width <= 0 || height <= 0)
    throw new Error('The photo crop is outside the owned image.')
  const clipped = await sharp(image.data)
    .extract({ left, top, width, height })
    .png()
    .toBuffer()
  return cropV9Asset(
    clipped,
    {
      slot_box_px: request.box,
      zoom: 1,
      focal_point: { x: 0.5, y: 0.5 },
      fade_edge: null,
      note: ''
    },
    request.mask
  )
}

export function createV9CampaignBackend(
  db: CampaignDb,
  row: ReferenceCampaign,
  input: V9PreparedCampaign,
  storage: V9CampaignStorage
): V9Backend & { artifact: () => Artifact | undefined } {
  const source = Buffer.from(input.source, 'base64')
  const ref = input.reference
  const ledger = new SupabaseBudgetLedger(db)
  const group = referenceDesignBudgetGroup(row.id)!
  const photos = new Map(input.brand.evidence.photos.map((p) => [p.id, p]))
  const products = new Map(input.brand.evidence.products.map((p) => [p.id, p]))
  let artifact: Artifact | undefined
  const sourceCrop = async (
    x: number,
    y: number,
    w: number,
    h: number,
    density = ref.capture_scale
  ) => {
    const left = Math.round(x * ref.capture_scale),
      top = Math.round(y * ref.capture_scale)
    const width = Math.max(1, Math.round((x + w) * ref.capture_scale) - left)
    const height = Math.max(1, Math.round((y + h) * ref.capture_scale) - top)
    if (
      left < 0 ||
      top < 0 ||
      x + w > ref.canvas_width_px + 0.01 ||
      y + h > ref.total_height_px + 0.01
    )
      throw new Error('A v9 map crop lies outside the captured reference.')
    return sharp(source, { limitInputPixels: 160000000 })
      .extract({ left, top, width, height })
      .resize(
        Math.max(1, Math.round(w * density)),
        Math.max(1, Math.round(h * density)),
        { fit: 'fill' }
      )
      .png()
      .toBuffer()
  }
  const publish = async (png: Buffer) => {
    const key = `published/${createHash('sha256').update(png).digest('hex')}.json`
    const previous = await storage.read<{ url: string }>(key)
    if (previous) return previous.url
    const url = await storage.publish(png, 'image/png')
    await storage.write(key, { url })
    return url
  }
  const sectionTops = new Map<number, number>()
  let currentMap: V9ProvenMap | null = null
  let storedMap: AssetMap | null = null
  const assetResult = async (
    proven: V9ProvenMap,
    decisions: Awaited<ReturnType<typeof getAssignments>>,
    generated: ReadonlyMap<
      string,
      { image: { base64: string }; evidence: object }
    >
  ): Promise<AssetMap> => {
    const key = `assets/${jsonHash([proven, decisions, [...generated].map(([id, a]) => [id, a.image.base64])])}.json`
    const saved = await storage.read<AssetMap>(key)
    if (saved) return saved
    const result: AssetMap = { slots: {}, vectors: {} }
    for (const s of proven.sections) {
      for (const vector of s.vectors)
        result.vectors[vector.vector_id] = await publish(
          await rasterizeV9Vector(vector.svg, vector.box_px.w, vector.box_px.h)
        )
      for (const slot of s.image_slots) {
        const decision = decisions.find(
          (item) => item.slot_id === slot.slot_id
        )!
        if (decision.decision === 'css') continue
        const generatedAsset = generated.get(slot.slot_id)
        let png: Buffer
        if (generatedAsset)
          png = Buffer.from(generatedAsset.image.base64, 'base64')
        else {
          const candidates = [
            decision.photo_id,
            ...decision.alternatives.map((alt) => alt.photo_id)
          ]
          const photo = candidates
            .map((id) => id && photos.get(id))
            .find(
              (p) =>
                p &&
                (!decision.product_id || p.product_id === decision.product_id)
            )
          const product = decision.product_id
            ? products.get(decision.product_id)
            : undefined
          const url = photo ? photo.url : product?.photos[0]
          if (!url)
            throw new Error(
              `No verified brand photo is available for slot ${slot.slot_id}.`
            )
          const path =
            typeof slot.design.mask_svg_path === 'string'
              ? slot.design.mask_svg_path
              : null
          png = await prepareOwnedPhoto(await v9ImageBytes(url), {
            box: slot.box_px,
            crop: photo && photo.crop === 'any' ? decision.crop : null,
            ...(path && photo && photo.crop === 'any'
              ? { mask: { kind: 'path', d: path } }
              : {})
          })
        }
        result.slots[slot.slot_id] = {
          url: await publish(png),
          width: slot.box_px.w,
          height: slot.box_px.h,
          ...(decision.product_id ? { product: decision.product_id } : {})
        }
      }
    }
    await storage.write(key, result)
    return result
  }
  const getAssignments = (input: Parameters<V9Backend['assets']>[1]) =>
    input.assignments
  return {
    receipts: storage,
    artifact: () => artifact,
    readProvenMap: (key) => storage.readMap<V9ProvenMap>(key),
    saveProvenMap: (key, data) => storage.writeMap(key, data),
    cut: async (bounds) => {
      sectionTops.set(bounds.ordinal, bounds.top_px)
      const crop = await cutV9Section(source, bounds, ref.capture_scale)
      const png = Buffer.from(crop.images[0]!.base64, 'base64')
      return { evidence: crop.evidence, images: [await visionImage(png)] }
    },
    prove: async (section) => {
      const y = sectionTops.get(section.ordinal)
      if (y === undefined)
        throw new Error('The section has no captured position.')
      const key = `proofs/${jsonHash([y, section])}.json`
      const saved =
        await storage.read<Awaited<ReturnType<V9Backend['prove']>>>(key)
      if (saved) return saved
      const slots = new Map<string, Buffer>()
      const boxes = new Map(
        section.layers.map((layer) => [layer.id, layer.reach_px])
      )
      const walk = (nodes: V9Section['nodes']) => {
        for (const node of nodes) {
          boxes.set(node.id, node.box_px)
          walk(node.children ?? [])
        }
      }
      walk(section.nodes)
      for (const slot of section.image_slots) {
        const box = boxes.get(slot.node_id)
        if (!box) throw new Error('An image slot has no mapped crop.')
        slots.set(
          slot.slot_id,
          await sourceCrop(box.x, y + box.y, box.w, box.h)
        )
      }
      for (const vector of section.vectors)
        slots.set(
          vector.vector_id,
          await rasterizeV9Vector(vector.svg, vector.box_px.w, vector.box_px.h)
        )
      const redraw = await redrawV9Section(section, slots)
      const original = await sourceCrop(
        0,
        y,
        ref.canvas_width_px,
        section.height_px,
        3
      )
      const proof = await v9ProofImages(
        original,
        Buffer.from(redraw.bytes),
        section
      )
      const result = {
        similarity: proof.similarity,
        matches: proof.similarity >= 99.5,
        evidence: {
          changed_pixels: proof.changedPixels,
          score: proof.similarity,
          visuals: ['redraw', '50% overlay', 'heatmap', 'labelled nodes']
        },
        images: await Promise.all(
          [proof.render, proof.overlay, proof.heatmap, proof.labelled].map(
            visionImage
          )
        )
      }
      await storage.write(key, result)
      return result
    },
    generate: async (request, previous, edit) => {
      const prior = previous?.evidence as
        { attempt?: number; raw?: NanoBananaImage } | undefined
      const attempt = (prior?.attempt ?? 0) + 1
      const stage = `${row.id}:1:3B-${request.slot_id}-${attempt}:1`
      const owned = new Map<string, NanoBananaImage>()
      for (const id of request.reference_photo_ids) {
        const photo = photos.get(id)
        if (
          !photo ||
          typeof photo.product_id !== 'string' ||
          !products.has(photo.product_id)
        )
          throw new Error(
            'A generated scene requested imagery outside the selected brand products.'
          )
        owned.set(
          id,
          (await visionImage(await v9ImageBytes(photo.url))) as NanoBananaImage
        )
      }
      const receipt = await storage.begin(
        stage,
        jsonHash([request, [...owned], prior?.raw, edit]),
        {
          bundles: {
            reference_package: {},
            work_so_far: {},
            task: { request, edit }
          },
          images: [...(prior?.raw ? [prior.raw] : []), ...owned.values()]
        }
      )
      if (receipt.state === 'complete')
        return receipt.output as Awaited<ReturnType<V9Backend['generate']>>
      if (receipt.state !== 'claimed')
        throw new Error(
          receipt.state === 'blocked'
            ? receipt.reason
            : 'Nano Banana generation needs a status check.'
        )
      const result = await generateV9Image(
        {
          tenant: row.tenant_id,
          group,
          operationId: stage,
          art: request,
          owned,
          previous: prior?.raw,
          edit
        },
        { ledger }
      )
      const png = await cropV9Asset(
        Buffer.from(result.image.base64, 'base64'),
        request.crop_plan
      )
      const image = {
        mediaType: 'image/png' as const,
        base64: png.toString('base64')
      }
      const output = {
        image,
        evidence: { attempt, raw: result.image, costMicro: result.costMicro }
      }
      await storage.finish(stage, { state: 'complete', output, runId: stage })
      return output
    },
    fallback: async () => null,
    assets: async (proven, assignments, generated) => {
      currentMap = proven
      storedMap = await assetResult(
        proven,
        getAssignments(assignments),
        generated
      )
      return storedMap
    },
    render: async (build, proven, inventory) => {
      const key = `renders/${jsonHash([build, inventory])}.json`
      const saved = await storage.read<Artifact>(key)
      if (saved) {
        artifact = saved
        return saved.rendered
      }
      const map = inventory as AssetMap
      const assetUrls = new Set([
        ...Object.values(map.slots).map((s) => s.url),
        ...Object.values(map.vectors),
        ...input.brand.evidence.photos.map((p) => p.url),
        input.brand.evidence.logos.light_background,
        input.brand.evidence.logos.dark_background
      ])
      const bakes = new Map<string, string>()
      for (const bake of build.bakes) {
        if (imageRefs(bake.html).some((pic) => !assetUrls.has(pic.target)))
          throw new Error(
            'A v9 bake uses an image outside the owned asset map.'
          )
        const photo = await captureV9Html(bake.html, {
          width: bake.width_px,
          height: bake.height_px,
          transparent: bake.transparent
        })
        bakes.set(bake.id, await publish(Buffer.from(photo.bytes)))
      }
      const options = {
        canvasWidth: ref.canvas_width_px,
        brand: input.brandStyle,
        assetUrls,
        bakes,
        links: new Set([
          ...input.brand.evidence.pages,
          ...input.brand.evidence.products.map((p) => p.url)
        ])
      }
      const marked = compileV9Email(build, options)
      const html = compileV9Email(build, { ...options, forDelivery: true })
      const previewHtml = previewFooterTags(marked, input.brandStyle.name)
      const capture = await captureV9Html(previewHtml, {
        width: ref.canvas_width_px,
        markedOnly: true
      })
      const geometry = positionIssues(proven, capture.elements)
      const names = input.brand.evidence.products.map((p) => p.name)
      const checks = hardProblems(html, {
        maxDiscountPercent: input.maxDiscount,
        known: names,
        brandName: input.brandStyle.name,
        subject: build.subject,
        preheader: build.preview
      })
      const copy = checkCopy({
        draft: {
          subject: build.subject,
          preview: build.preview,
          blocks: build.sections.map((s) => ({
            id: String(s.ordinal),
            text: s.html
          }))
        },
        facts: input.facts,
        ...input.offers,
        productNames: names,
        sendAt: input.at
      })
      const rendered = {
        evidence: {
          geometry,
          checks,
          copy: copy.failures,
          canvas_width_px: ref.canvas_width_px
        },
        images: [await visionImage(Buffer.from(capture.bytes))],
        checks_pass: !geometry.length && !checks.length && !copy.failures.length
      }
      artifact = {
        draft: {
          subject: build.subject,
          preview: build.preview,
          html,
          links: emailLinks(html)
        },
        preview: rendered.images[0]!.base64,
        limitations: build.limitations,
        rendered
      }
      await storage.write(key, artifact)
      return rendered
    },
    repairAssets: async (review, inventory) => {
      if (!currentMap || !storedMap || review.asset_actions.length === 0)
        return inventory
      // Preserve the reviewed repair instructions. Only explicitly supplied
      // measured crop coordinates can drive an automatic recrop.
      const revised = {
        ...(inventory as AssetMap),
        slots: { ...storedMap.slots }
      }
      for (const action of review.asset_actions) {
        if (action.action !== 'recrop' || !action.crop || !action.photo_id)
          throw new Error(
            `The reviewer requested ${action.action} for ${action.slot_id}. The candidate and repair instructions are saved.`
          )
        const photo =
          typeof action.photo_id === 'string'
            ? photos.get(action.photo_id)
            : undefined
        const slot = currentMap.sections
          .flatMap((s) => s.image_slots)
          .find((s) => s.slot_id === action.slot_id)
        const crop = action.crop as NonNullable<CropRequest['crop']>
        if (
          !photo ||
          photo.crop !== 'any' ||
          !slot ||
          ![crop.x, crop.y, crop.w, crop.h].every(Number.isFinite) ||
          crop.w <= 0 ||
          crop.h <= 0
        )
          throw new Error(
            `The reviewer did not supply a valid owned-photo crop for ${action.slot_id}.`
          )
        const previous = revised.slots[action.slot_id]
        if (previous?.product && previous.product !== photo.product_id)
          throw new Error('An asset repair would change the featured product.')
        const png = await prepareOwnedPhoto(await v9ImageBytes(photo.url), {
          box: slot.box_px,
          crop
        })
        revised.slots[action.slot_id] = {
          ...previous,
          url: await publish(png),
          width: slot.box_px.w,
          height: slot.box_px.h
        }
      }
      return revised
    }
  }
}
