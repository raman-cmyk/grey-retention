// @vitest-environment node
import { it, expect } from 'vitest'
import { mergeCloneMappings } from './clone-map-batches'
import { measuredMappingSchema } from './clone-plan-schema'
const batch = (index: number) =>
  measuredMappingSchema.parse({
    colour_map: [
      {
        reference_hex: '#111111',
        brand_hex: '#222222',
        brand_role: 'ink',
        derived: false,
        section_index: null,
        reason: 'Brand ink'
      }
    ],
    font_map: [],
    sections: [
      {
        reference_index: index,
        kept: true,
        category: null,
        reason: 'Preserved'
      }
    ],
    slots: [],
    generation_requests: [],
    icons: [],
    logo: null,
    offers: [],
    products: [],
    gaps: []
  })
it('assembles complete disjoint sections and scopes their colour decisions', () => {
  const m = mergeCloneMappings([0, 1], [batch(0), batch(1)])
  expect(m.sections.map((s) => s.reference_index)).toEqual([0, 1])
  expect(m.colour_map.map((s) => s.section_index)).toEqual([0, 1])
})
it('rejects missing batches and sibling writes before whole-design checks', () => {
  expect(() => mergeCloneMappings([0, 1], [batch(0)])).toThrow('coverage')
  const b = batch(1)
  b.slots.push({
    section_index: 0,
    element_id: 'foreign',
    source: 'BUILD_FROM_SHAPES',
    asset_url: null,
    fit: 'FIT',
    focal_point: null,
    reason: 'Invalid scope'
  })
  expect(() => mergeCloneMappings([0, 1], [batch(0), b])).toThrow('scope')
})
