// @vitest-environment node
import { it, expect } from 'vitest'
import { resolveCloneMappingGaps } from './clone-mapping-resolutions'
import { measuredMappingSchema } from './clone-plan-schema'
import type { CanonicalCloneElement } from './clone-canonical'
import type { CloneGateFacts } from './clone-plan-gates'
const mapping = () =>
  measuredMappingSchema.parse({
    colour_map: [],
    font_map: [],
    sections: [
      { reference_index: 0, kept: true, category: null, reason: 'Preserved' }
    ],
    slots: [],
    generation_requests: [],
    icons: [],
    logo: null,
    offers: [],
    products: [],
    gaps: [{ section_index: 0, element_id: 'slot', problem: 'Proposed gap' }]
  })
const base = () => ({
  mapping: mapping(),
  elements: [
    { id: 'slot', sectionIndex: 0, role: 'logo' }
  ] as CanonicalCloneElement[],
  archive: {
    tenantId: '11111111-1111-4111-8111-111111111111',
    name: 'Synthetic',
    knowledge: {},
    assets: [
      {
        id: 'logo',
        kind: 'logo' as const,
        label: 'Logo',
        url: 'https://brand.example/logo.png',
        active: true,
        details: {}
      }
    ]
  },
  facts: {
    offer: { percent: 20, code: 'WEEKEND', automatic: false, productIds: null },
    evidence: {
      sections: [{ sectionId: 's', offerRequired: true, category: null }]
    }
  } as CloneGateFacts,
  sections: [{ id: 's', index: 0 }],
  assetMetadata: {} as Record<string, Record<string, unknown>>
})
it('resolves an unavailable-logo note only after the exact owned logo has successful pixel inspection', () => {
  const i = base()
  i.mapping.logo = {
    section_index: 0,
    element_id: 'slot',
    asset_url: 'https://brand.example/logo.png'
  }
  i.mapping.slots = [
    {
      section_index: 0,
      element_id: 'slot',
      source: 'BRAND_ASSET',
      asset_url: 'https://brand.example/logo.png',
      fit: 'FIT',
      focal_point: null,
      reason: 'Owned'
    }
  ]
  expect(resolveCloneMappingGaps(i).mapping.gaps).toHaveLength(1)
  i.assetMetadata['https://brand.example/logo.png'] = {
    sourceDigest: 'a'.repeat(64),
    width: 100,
    height: 20
  }
  expect(resolveCloneMappingGaps(i).mapping.gaps).toHaveLength(0)
  expect(i.mapping.gaps).toHaveLength(1)
  i.elements[0].role = 'award_seal'
  expect(resolveCloneMappingGaps(i).mapping.gaps).toHaveLength(1)
})
it('replaces a verified offer ribbon with only the approved offer facts, preserving the raw model receipt', () => {
  const i = base()
  i.elements[0].role = 'ribbon_banner'
  i.elements[0].text = { live: true } as CanonicalCloneElement['text']
  i.mapping.offers = [
    {
      section_index: 0,
      element_id: 'slot',
      action: 'replace_content_keep_design',
      value: 'An unsupported gift',
      source_id: 'source'
    }
  ]
  const result = resolveCloneMappingGaps(i)
  expect(result.mapping.gaps).toHaveLength(0)
  expect(result.mapping.offers[0].value).toBe('20% off with code WEEKEND')
  expect(i.mapping.offers[0].value).toBe('An unsupported gift')
  i.facts.offer = null
  expect(resolveCloneMappingGaps(i).mapping.gaps).toHaveLength(1)
})
