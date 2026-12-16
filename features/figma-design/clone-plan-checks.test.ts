// @vitest-environment node
import { it, expect } from 'vitest'
import { checkMeasuredMapping } from './clone-plan-checks'
import { measuredMappingSchema } from './clone-plan-schema'
import { categoryMapDigest, type CloneGateFacts } from './clone-plan-gates'
import type { CanonicalCloneElement } from './clone-canonical'
const tenant = '11111111-1111-4111-8111-111111111111'
function fixture() {
  const categories = {
    tenantId: tenant,
    categories: [],
    approval: {
      digest: '',
      approvedBy: tenant,
      approvedAt: '2026-12-16T00:00:00Z'
    }
  }
  categories.approval.digest = categoryMapDigest(categories)
  const facts: CloneGateFacts = {
    tenantId: tenant,
    products: [
      {
        id: 'balm',
        title: 'Balm',
        priceMinor: 1000,
        compareAtMinor: null,
        active: true
      }
    ],
    offer: null,
    approvedClaims: [],
    categories,
    evidence: {
      referenceDigest: 'a'.repeat(64),
      sections: [{ sectionId: 's1', category: null, offerRequired: false }],
      productRepeatLimits: {},
      imageRepeatLimits: {},
      complete: true
    }
  }
  const element: CanonicalCloneElement = {
    id: 'product',
    memberIds: ['source'],
    sectionIndex: 0,
    box: { x: 20, y: 20, width: 100, height: 150 },
    role: 'product_cutout',
    cornerStyle: 'square',
    fill: 'image',
    paintOrder: 1,
    rotation: 0,
    text: null,
    ocrText: '',
    fontSize: null,
    colours: [],
    shapeIds: [],
    warnings: []
  }
  const mapping = measuredMappingSchema.parse({
    colour_map: [],
    font_map: [],
    sections: [
      { reference_index: 0, kept: true, category: null, reason: 'General hero' }
    ],
    slots: [
      {
        section_index: 0,
        element_id: 'product',
        source: 'BRAND_ASSET',
        asset_url: 'https://brand.example/cut.png',
        fit: 'FIT',
        focal_point: null,
        reason: 'Owned product cutout'
      }
    ],
    generation_requests: [],
    icons: [],
    logo: null,
    offers: [],
    products: [
      {
        section_index: 0,
        element_ids: ['product'],
        product_id: 'balm',
        name: 'Balm',
        price: 1000,
        compare_at: null
      }
    ],
    gaps: []
  })
  return {
    mapping,
    elements: [element],
    sections: [{ id: 's1', index: 0 }],
    archive: {
      tenantId: tenant,
      name: 'Synthetic',
      knowledge: {},
      assets: [
        {
          id: 'cut',
          kind: 'cutout' as const,
          label: 'Balm',
          url: 'https://brand.example/cut.png',
          active: true,
          details: { productId: 'balm' }
        }
      ]
    },
    workspace: {
      tenantId: tenant,
      name: 'Synthetic',
      site: 'https://brand.example',
      bookVersion: 1,
      book: '{}',
      colors: { ink: '#222222', paper: '#ffffff', accent: '#123456' },
      fonts: ['Brand Sans'],
      logos: [],
      guidelines: []
    },
    facts,
    socialUrls: [],
    assetMetadata: {
      'https://brand.example/cut.png': { hasUsefulTransparency: true }
    }
  }
}
it('accepts inspected owned cutouts and current catalog identity in a confirmed general hero', () => {
  expect(checkMeasuredMapping(fixture())).toEqual([])
})
it('blocks a merged product slot when the audited source contains more packages', () => {
  const x = fixture()
  x.facts.evidence!.productCounts = { s1: 2 }
  expect(checkMeasuredMapping(x)).toContainEqual(
    expect.objectContaining({ gate: 'G0' })
  )
  x.facts.evidence!.productCounts = { s1: 1 }
  expect(checkMeasuredMapping(x)).toEqual([])
})
it('blocks opaque or uninspected cutouts, wrong product bindings and stale prices', () => {
  const x = fixture()
  x.assetMetadata['https://brand.example/cut.png'].hasUsefulTransparency = false
  expect(checkMeasuredMapping(x).map((p) => p.gate)).toContain('G6')
  x.assetMetadata = {} as typeof x.assetMetadata
  expect(checkMeasuredMapping(x).map((p) => p.gate)).toContain('G0')
  const y = fixture()
  y.archive.assets[0].details.productId = 'another-product'
  y.mapping.products[0].price = 999
  expect(checkMeasuredMapping(y).map((p) => p.gate)).toEqual(
    expect.arrayContaining(['G2', 'G9'])
  )
})
it('keeps planner gaps as failures and refuses product photos in social-icon slots', () => {
  const x = fixture()
  x.mapping.gaps.push({
    section_index: 0,
    element_id: 'product',
    problem: 'Missing verified artwork'
  })
  expect(checkMeasuredMapping(x)).toContainEqual(
    expect.objectContaining({ gate: 'G0', reason: 'Missing verified artwork' })
  )
  x.elements[0].role = 'icon_social'
  expect(checkMeasuredMapping(x).map((p) => p.gate)).toContain('G6')
})
