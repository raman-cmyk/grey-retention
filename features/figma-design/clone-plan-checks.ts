import {
  availableCloneFont,
  type CloneFontInventory
} from './clone-font-inventory'
import type { CanonicalCloneElement } from './clone-canonical'
import type { MeasuredMapping, MeasuredCopy } from './clone-plan-schema'
import type { BrandArchive } from './archive'
import type { BrandWorkspace } from './workspace'
import {
  checkClonePlan,
  type CloneGateFacts,
  type CloneGatePlan
} from './clone-plan-gates'
export type ClonePipelineProblem = {
  gate: string
  sectionIndex: number
  elementIds: string[]
  reason: string
  step:
    | 'ANALYST'
    | 'SLOT_MAPPER'
    | 'COPY_FITTER'
    | 'DESIGNER'
    | 'ART_GENERATOR'
    | 'EXPORTER'
    | 'HUMAN'
}
export const cloneImageRoles = new Set([
  'logo',
  'product_cutout',
  'styled_product_tile',
  'lifestyle_photo',
  'scene_artwork',
  'texture_background',
  'icon_social',
  'icon_ui'
])
export function checkMeasuredMapping(input: {
  mapping: MeasuredMapping
  elements: CanonicalCloneElement[]
  sections: { id: string; index: number }[]
  archive: BrandArchive
  workspace: BrandWorkspace
  facts: CloneGateFacts
  socialUrls: string[]
  availableFonts?: CloneFontInventory
  assetMetadata: Record<string, Record<string, unknown>>
}) {
  const { mapping: m, elements, sections, archive, workspace, facts } = input,
    problems: ClonePipelineProblem[] = []
  const fail = (
      gate: string,
      sectionIndex: number,
      elementIds: string[],
      reason: string,
      step: ClonePipelineProblem['step'] = 'SLOT_MAPPER'
    ) => problems.push({ gate, sectionIndex, elementIds, reason, step }),
    element = (section: number, id: string) =>
      elements.find((e) => e.sectionIndex === section && e.id === id),
    kept = (index: number) =>
      m.sections.find((s) => s.reference_index === index)?.kept === true
  if (
    m.sections.length !== sections.length ||
    new Set(m.sections.map((s) => s.reference_index)).size !==
      sections.length ||
    sections.some((s) => !m.sections.some((x) => x.reference_index === s.index))
  )
    throw Error('clone_mapper_section_coverage')
  for (const section of sections) {
    const expected = facts.evidence?.productCounts?.[section.id]
    if (
      expected !== undefined &&
      kept(section.index) &&
      m.products.filter((p) => p.section_index === section.index).length !==
        expected
    )
      fail(
        'G0',
        section.index,
        [],
        'The source contains ' +
          expected +
          ' individual products; every one needs a distinct product assignment'
      )
  }
  for (const s of m.sections)
    if (!s.kept && !m.gaps.some((g) => g.section_index === s.reference_index))
      fail(
        'G0',
        s.reference_index,
        [],
        'A removed section requires an explicit inventory gap'
      )
  for (const gap of m.gaps)
    fail('G0', gap.section_index, [gap.element_id], gap.problem)
  for (const colour of m.colour_map)
    if (
      !colour.derived &&
      !Object.values(workspace.colors).some(
        (c) => c.toLowerCase() === colour.brand_hex.toLowerCase()
      )
    )
      fail(
        'G6',
        colour.section_index ?? sections[0].index,
        [],
        'A non-derived colour is outside the saved brand palette'
      )
  const urls = new Set(archive.assets.filter((a) => a.active).map((a) => a.url))
  for (const slot of m.slots) {
    const e = element(slot.section_index, slot.element_id)
    if (!e || !kept(slot.section_index))
      throw Error('clone_mapper_unknown_slot')
    if (
      m.slots.filter(
        (s) =>
          s.section_index === slot.section_index &&
          s.element_id === slot.element_id
      ).length !== 1
    )
      throw Error('clone_mapper_duplicate_slot')
    if (slot.source === 'BRAND_ASSET') {
      const asset = archive.assets.find(
        (a) => a.url === slot.asset_url && a.active
      )
      if (!asset || !urls.has(slot.asset_url!))
        throw Error('clone_mapper_unowned_asset')
      const metadata = input.assetMetadata[slot.asset_url!]
      if (!metadata)
        fail(
          'G0',
          slot.section_index,
          [e.id],
          'Selected asset has no successful pixel inspection'
        )
      const binding = m.products.find(
        (p) =>
          p.section_index === slot.section_index && p.element_ids.includes(e.id)
      )
      if (
        binding &&
        asset.kind === 'cutout' &&
        asset.details.productId !== binding.product_id
      )
        fail(
          'G2',
          slot.section_index,
          [e.id],
          'The selected cutout belongs to a different catalog product'
        )
      if (e.role === 'logo' && asset.kind !== 'logo')
        fail(
          'G6',
          slot.section_index,
          [e.id],
          'A logo slot must contain the brand logo'
        )
      if (
        ['icon_social', 'icon_ui', 'info_tile', 'badge', 'award_seal'].includes(
          e.role
        )
      )
        fail(
          'G6',
          slot.section_index,
          [e.id],
          'An icon or information slot cannot contain a product photo'
        )
      if (
        ['scene_artwork', 'styled_product_tile'].includes(e.role) &&
        ['product', 'cutout'].includes(asset.kind)
      )
        fail(
          'G6',
          slot.section_index,
          [e.id],
          'A plain product image cannot replace designed artwork'
        )
      if (
        e.role === 'product_cutout' &&
        (asset.kind !== 'cutout' || metadata?.hasUsefulTransparency !== true)
      )
        fail(
          'G6',
          slot.section_index,
          [e.id],
          'A cutout slot needs an inspected transparent product cutout'
        )
    }
    if (
      slot.source.startsWith('GENERATE_') &&
      m.generation_requests.filter(
        (g) => g.section_index === slot.section_index && g.element_id === e.id
      ).length !== 1
    )
      fail(
        'G0',
        slot.section_index,
        [e.id],
        'Missing unique generation request'
      )
    if (
      ['icon_social', 'icon_ui'].includes(e.role) &&
      slot.source !== 'ICON_SET'
    )
      fail('G6', slot.section_index, [e.id], 'Icon slots must use the icon set')
  }
  for (const e of elements.filter((e) => kept(e.sectionIndex))) {
    if (
      cloneImageRoles.has(e.role) &&
      !m.slots.some(
        (s) => s.section_index === e.sectionIndex && s.element_id === e.id
      ) &&
      !m.gaps.some(
        (g) => g.section_index === e.sectionIndex && g.element_id === e.id
      )
    )
      fail(
        'G0',
        e.sectionIndex,
        [e.id],
        'Image slot has no source or flagged gap'
      )
    if (e.text && !cloneImageRoles.has(e.role))
      for (const [runIndex, run] of e.text.runs.entries()) {
        if (
          !m.colour_map.some(
            (c) =>
              c.reference_hex.toLowerCase() === run.colour.toLowerCase() &&
              (c.section_index === e.sectionIndex || c.section_index === null)
          )
        )
          fail(
            'G0',
            e.sectionIndex,
            [e.id],
            'Measured text colour has no brand mapping'
          )
        const fonts = m.font_map.filter(
          (f) =>
            f.section_index === e.sectionIndex &&
            f.element_id === e.id &&
            f.run_index === runIndex
        )
        if (fonts.length !== 1)
          fail(
            'G0',
            e.sectionIndex,
            [e.id],
            'Each text run needs exactly one font map'
          )
        else if (!workspace.fonts.includes(fonts[0].brand_font))
          fail(
            'G6',
            e.sectionIndex,
            [e.id],
            'Mapped font is not a saved brand family'
          )
        else if (
          input.availableFonts &&
          !availableCloneFont(
            {
              family: fonts[0].brand_font,
              weight: fonts[0].weight,
              italic: fonts[0].italic
            },
            input.availableFonts
          )
        )
          fail(
            'G6',
            e.sectionIndex,
            [e.id],
            'Mapped font weight or italic style is unavailable in the brand Figma file'
          )
        else if (fonts[0].italic !== run.italic && !fonts[0].fallback_note)
          fail(
            'G6',
            e.sectionIndex,
            [e.id],
            'A missing italic contrast requires an explicit fallback'
          )
      }
  }
  for (const f of m.font_map) {
    const e = element(f.section_index, f.element_id)
    if (!e?.text || f.run_index >= e.text.runs.length)
      throw Error('clone_mapper_unknown_font_run')
  }
  for (const icon of m.icons) {
    const e = element(icon.section_index, icon.element_id)
    if (!e || !['icon_social', 'icon_ui'].includes(e.role))
      throw Error('clone_mapper_unknown_icon')
    if (e.role === 'icon_social' && !input.socialUrls.includes(icon.url))
      fail(
        'G9',
        icon.section_index,
        [e.id],
        'Social URL is not present in the brand source',
        'HUMAN'
      )
  }
  for (const g of m.generation_requests) {
    const e = element(g.section_index, g.element_id)
    if (
      !e ||
      Math.abs(g.size_px.w - e.box.width) > 1 ||
      Math.abs(g.size_px.h - e.box.height) > 1
    )
      throw Error('clone_mapper_invented_art_dimensions')
    for (const p of g.products)
      if (
        !facts.products.some((f) => f.id === p.product_id && f.active) ||
        !urls.has(p.cutout_url)
      )
        throw Error('clone_mapper_unknown_generated_product')
  }
  for (const p of m.products) {
    const actual = facts.products.find((f) => f.id === p.product_id && f.active)
    if (
      !actual ||
      p.name !== actual.title ||
      p.price !== actual.priceMinor ||
      p.compare_at !== actual.compareAtMinor
    )
      fail(
        'G9',
        p.section_index,
        p.element_ids,
        'Product identity/name/price differs from the current catalog'
      )
    if (p.element_ids.some((id) => !element(p.section_index, id)))
      throw Error('clone_mapper_unknown_product_element')
  }
  const plan: CloneGatePlan = {
    tenantId: facts.tenantId,
    sections: sections.map((s) => ({
      sectionId: s.id,
      products: m.products
        .filter((p) => p.section_index === s.index && kept(s.index))
        .map((p) => ({
          elementId:
            p.element_ids.find((id) =>
              cloneImageRoles.has(element(s.index, id)!.role)
            ) ?? p.element_ids[0],
          productId: p.product_id
        })),
      images: m.slots
        .filter(
          (x) =>
            x.section_index === s.index &&
            x.asset_url &&
            element(s.index, x.element_id)?.role !== 'logo' &&
            !element(s.index, x.element_id)?.role.startsWith('icon_')
        )
        .map((x) => ({ elementId: x.element_id, imageId: x.asset_url! })),
      texts: []
    })),
    unresolved: []
  }
  // Identity/category/repetition are checked now. Offer and description checks follow actual fitted copy.
  for (const f of checkClonePlan(plan, facts).filter(
    (f) => f.gate !== 'G9' && f.gate !== 'G3'
  ))
    for (const s of f.sectionIds)
      fail(
        f.gate,
        sections.find((x) => x.id === s)!.index,
        f.elementIds,
        f.reason,
        f.step
      )
  return problems
}
export function checkMeasuredCopy(input: {
  copy: MeasuredCopy
  mapping: MeasuredMapping
  elements: CanonicalCloneElement[]
  sections: { id: string; index: number }[]
  facts: CloneGateFacts
}) {
  const { copy, mapping, elements, sections, facts } = input,
    problems: ClonePipelineProblem[] = [],
    textSlots = elements.filter(
      (e) =>
        e.text &&
        !cloneImageRoles.has(e.role) &&
        mapping.sections.some(
          (s) => s.reference_index === e.sectionIndex && s.kept
        )
    ),
    seen = new Set<string>()
  for (const c of copy.copy) {
    const key = c.section_index + ':' + c.element_id,
      e = textSlots.find(
        (e) => e.sectionIndex === c.section_index && e.id === c.element_id
      )
    if (!e || seen.has(key)) throw Error('clone_copy_unknown_or_duplicate_slot')
    seen.add(key)
    const assigned = mapping.products.find(
      (p) =>
        p.section_index === c.section_index &&
        p.element_ids.includes(c.element_id)
    )
    if (
      assigned &&
      ['headline', 'subheadline'].includes(e.role) &&
      !c.runs
        .map((r) => r.text)
        .join('')
        .replace(/\s+/g, ' ')
        .toLowerCase()
        .includes(assigned.name.toLowerCase())
    )
      problems.push({
        gate: 'G9',
        sectionIndex: c.section_index,
        elementIds: [c.element_id],
        reason: 'A product-name slot must contain its exact catalog name',
        step: 'COPY_FITTER'
      })
    if (c.runs.length !== e.text!.runs.length)
      problems.push({
        gate: 'G6',
        sectionIndex: c.section_index,
        elementIds: [c.element_id],
        reason: 'Copy lost the measured mixed-style run split',
        step: 'COPY_FITTER'
      })
  }
  for (const e of textSlots)
    if (!seen.has(e.sectionIndex + ':' + e.id))
      problems.push({
        gate: 'G0',
        sectionIndex: e.sectionIndex,
        elementIds: [e.id],
        reason:
          copy.could_not_fit.find((c) => c.element_id === e.id)?.problem ??
          'Missing fitted text',
        step: 'COPY_FITTER'
      })
  if (
    facts.offer &&
    !copy.copy.some((c) =>
      c.runs
        .map((r) => r.text)
        .join('')
        .toLowerCase()
        .includes(facts.offer!.code.toLowerCase())
    )
  )
    problems.push({
      gate: 'G9',
      sectionIndex: sections[0].index,
      elementIds: [],
      reason: 'Approved discount code is missing from the fitted email',
      step: 'COPY_FITTER'
    })
  const plan: CloneGatePlan = {
    tenantId: facts.tenantId,
    sections: sections.map((s) => ({
      sectionId: s.id,
      products: mapping.products
        .filter((p) => p.section_index === s.index)
        .map((p) => ({
          elementId:
            p.element_ids.find((id) =>
              elements.some((e) => e.id === id && cloneImageRoles.has(e.role))
            ) ?? p.element_ids[0],
          productId: p.product_id
        })),
      images: [],
      texts: copy.copy
        .filter((c) => c.section_index === s.index)
        .map((c) => {
          const e = textSlots.find(
              (e) => e.sectionIndex === s.index && e.id === c.element_id
            )!,
            text = c.runs.map((r) => r.text).join(''),
            product = mapping.products.find(
              (p) =>
                p.section_index === s.index &&
                p.element_ids.includes(c.element_id)
            ),
            percent = /(\d+(?:\.\d+)?)\s*%/.exec(text),
            numericPrice = ['price', 'compare_at_price'].includes(e.role)
              ? Number(text.replace(/[^0-9.,]/g, '').replace(/,/g, '')) * 100
              : null
          return {
            elementId: e.id,
            role:
              e.role === 'body'
                ? ('description' as const)
                : e.role === 'headline'
                  ? ('headline' as const)
                  : percent
                    ? ('offer' as const)
                    : numericPrice !== null
                      ? ('price' as const)
                      : ('other' as const),
            text,
            productId: product?.product_id ?? null,
            priceMinor:
              numericPrice !== null && Number.isFinite(numericPrice)
                ? Math.round(numericPrice)
                : null,
            compareAt: e.role === 'compare_at_price',
            percent: percent ? Number(percent[1]) : null,
            code:
              facts.offer &&
              text.toLowerCase().includes(facts.offer.code.toLowerCase())
                ? facts.offer.code
                : null,
            claim: ['award_seal', 'info_tile'].includes(e.role) ? text : null
          }
        })
    })),
    unresolved: []
  }
  for (const f of checkClonePlan(plan, facts).filter((f) =>
    ['G3', 'G9'].includes(f.gate)
  ))
    for (const s of f.sectionIds)
      problems.push({
        gate: f.gate,
        sectionIndex: sections.find((x) => x.id === s)!.index,
        elementIds: f.elementIds,
        reason: f.reason,
        step: f.step
      })
  return problems
}
