import {
  partsOf,
  type Blueprint,
  type Item
} from '@/features/email/design-engine/blueprint'
/** Check immutable measured geometry before any native writes. Not a claim of visual fidelity. */
export function assertExactLayout(
  source: Blueprint,
  document: Blueprint,
  allowedImages: readonly string[]
) {
  if (
    document.width !== source.width ||
    document.sections.length !== source.sections.length
  )
    throw Error('exact_clone_section_count_or_width_changed')
  const near = (a: number, b: number) => Math.abs(a - b) <= 1 // Subpixel measurement/serialization tolerance only.
  if (
    !near(source.margin.top, document.margin.top) ||
    !near(source.margin.bottom, document.margin.bottom) ||
    !near(source.bottom, document.bottom)
  )
    throw Error('exact_clone_outer_spacing_changed')
  function slots(source: Item[], target: Item[]) {
    // Flattened panels need visual reconstruction; their internal native tree is intentionally new.
    if (source.every((p) => p.type === 'image' || p.type === 'divider')) return
    if (source.length !== target.length)
      throw Error('exact_clone_native_slots_changed')
    source.forEach((p, i) => {
      const d = target[i]
      if (p.type !== d.type) throw Error('exact_clone_native_slots_changed')
      if (p.type === 'row' && d.type === 'row') {
        if (
          p.columns.length !== d.columns.length ||
          !near(p.height, d.height) ||
          !near(p.gapBefore, d.gapBefore)
        )
          throw Error('exact_clone_columns_changed')
        p.columns.forEach((c, j) => {
          const e = d.columns[j]
          if (
            !(['x', 'y', 'width', 'height', 'bottom'] as const).every((k) =>
              near(c[k], e[k])
            )
          )
            throw Error('exact_clone_column_geometry_changed')
          slots(c.items, e.items)
        })
      } else if (
        p.type !== 'row' &&
        d.type !== 'row' &&
        !(['x', 'width', 'height', 'gapBefore'] as const).every((k) =>
          near(p[k], d[k])
        )
      )
        throw Error('exact_clone_slot_geometry_changed')
    })
  }
  source.sections.forEach((s, i) => {
    const d = document.sections[i]
    if (d.unsupported)
      throw Error('exact_clone_unsupported_section:' + s.ordinal)
    if (
      s.ordinal !== d.ordinal ||
      s.kind !== d.kind ||
      !['x', 'width', 'height', 'gapBefore', 'bottom'].every((k) =>
        near(s[k as 'width'], d[k as 'width'])
      )
    )
      throw Error('exact_clone_section_geometry_changed:' + s.ordinal)
    if (!d.items.length && s.items.length)
      throw Error('exact_clone_section_empty:' + s.ordinal)
    slots(s.items, d.items)
  })
  for (const p of document.sections.flatMap((s) => partsOf(s.items))) {
    if (p.type === 'image' && (!p.src || !allowedImages.includes(p.src)))
      throw Error('exact_clone_unapproved_image')
  }
}
