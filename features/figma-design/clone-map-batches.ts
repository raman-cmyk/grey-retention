import {
  measuredMappingSchema,
  type MeasuredMapping
} from './clone-plan-schema'
/** A section-scoped answer cannot overwrite a sibling. Full-design gates still run after assembly. */
export function mergeCloneMappings(
  indices: number[],
  batches: MeasuredMapping[]
) {
  if (indices.length !== batches.length || !indices.length)
    throw Error('clone_map_batch_coverage')
  for (const [i, b] of batches.entries()) {
    const index = indices[i]
    if (
      b.sections.length !== 1 ||
      b.sections[0].reference_index !== index ||
      [
        ...b.font_map,
        ...b.slots,
        ...b.generation_requests,
        ...b.icons,
        ...b.offers,
        ...b.products,
        ...b.gaps,
        ...(b.logo ? [b.logo] : [])
      ].some((e) => e.section_index !== index) ||
      b.colour_map.some(
        (e) => e.section_index !== null && e.section_index !== index
      )
    )
      throw Error('clone_map_batch_scope')
  }
  const logos = batches.flatMap((b) => (b.logo ? [b.logo] : []))
  if (logos.length > 1) throw Error('clone_map_multiple_logos')
  return measuredMappingSchema.parse({
    colour_map: batches.flatMap((b, i) =>
      b.colour_map.map((c) => ({ ...c, section_index: indices[i] }))
    ),
    font_map: batches.flatMap((b) => b.font_map),
    sections: batches.flatMap((b) => b.sections),
    slots: batches.flatMap((b) => b.slots),
    generation_requests: batches.flatMap((b) => b.generation_requests),
    icons: batches.flatMap((b) => b.icons),
    logo: logos[0] ?? null,
    offers: batches.flatMap((b) => b.offers),
    products: batches.flatMap((b) => b.products),
    gaps: batches.flatMap((b) => b.gaps)
  })
}
