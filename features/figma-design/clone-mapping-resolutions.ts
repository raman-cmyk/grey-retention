import type { MeasuredMapping } from './clone-plan-schema'
import type { CanonicalCloneElement } from './clone-canonical'
import type { BrandArchive } from './archive'
import type { CloneGateFacts } from './clone-plan-gates'
/** Preserve raw model notes; resolve only independently proven owned logos and the explicitly approved offer replacement. */
export function resolveCloneMappingGaps(input: {
  mapping: MeasuredMapping
  elements: CanonicalCloneElement[]
  archive: BrandArchive
  facts: CloneGateFacts
  sections: { id: string; index: number }[]
  assetMetadata: Record<string, Record<string, unknown>>
}) {
  const mapping = structuredClone(input.mapping),
    resolved: MeasuredMapping['gaps'] = []
  mapping.gaps = mapping.gaps.filter((g) => {
    const e = input.elements.find(
      (e) => e.id === g.element_id && e.sectionIndex === g.section_index
    )
    if (!e) return true
    const slot = mapping.slots.find(
        (s) => s.element_id === e.id && s.section_index === e.sectionIndex
      ),
      asset = input.archive.assets.find(
        (a) => a.url === slot?.asset_url && a.kind === 'logo' && a.active
      ),
      meta = slot?.asset_url ? input.assetMetadata[slot.asset_url] : null
    if (
      e.role === 'logo' &&
      asset &&
      slot?.source === 'BRAND_ASSET' &&
      meta?.sourceDigest &&
      meta.width &&
      meta.height &&
      mapping.logo?.asset_url === asset.url &&
      mapping.logo.element_id === e.id
    ) {
      resolved.push(g)
      return false
    }
    const offer = mapping.offers.find(
        (o) =>
          o.element_id === e.id &&
          o.section_index === e.sectionIndex &&
          o.action === 'replace_content_keep_design'
      ),
      section = input.sections.find((s) => s.index === e.sectionIndex),
      required = input.facts.evidence?.sections.find(
        (s) => s.sectionId === section?.id
      )?.offerRequired
    if (
      e.role === 'ribbon_banner' &&
      e.text?.live &&
      required &&
      input.facts.offer &&
      offer
    ) {
      offer.value = `${input.facts.offer.percent}% off with code ${input.facts.offer.code}`
      offer.source_id = input.facts.offer.code
      resolved.push(g)
      return false
    }
    return true
  })
  return { mapping, resolved }
}
