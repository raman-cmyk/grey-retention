// @vitest-environment node
import { describe, it, expect } from 'vitest'
import { gatePlanFromDocument } from './clone-plan-adapter'
import { checkClonePlan, type CloneGateFacts } from './clone-plan-gates'
import {
  blueprint,
  section,
  image,
  font
} from '@/features/email/design-engine/fixtures'
import type { BrandArchive } from './archive'
import type { ArtworkDocument } from './artwork'
const tenant = '11111111-1111-4111-8111-111111111111'
const url = 'https://brand.example/product.png'
const archive: BrandArchive = {
  tenantId: tenant,
  name: 'Sample',
  knowledge: {},
  assets: [
    {
      id: 'balm',
      kind: 'product',
      label: '100% Pure Balm',
      url,
      active: true,
      details: {}
    }
  ]
}
const facts: CloneGateFacts = {
  tenantId: tenant,
  products: [
    {
      id: 'balm',
      title: '100% Pure Balm',
      priceMinor: 2000,
      compareAtMinor: null,
      active: true
    }
  ],
  offer: null,
  approvedClaims: [],
  categories: null,
  evidence: null
}
function document(text = '100% Pure Balm'): ArtworkDocument {
  return {
    ...blueprint({
      margin: { top: 0, bottom: 0 },
      bottom: 0,
      sections: [section({ items: [image({ src: url })] })]
    }),
    artworks: [
      {
        path: 's0.i0',
        background: '#ffffff',
        layers: [
          {
            type: 'image',
            x: 0,
            y: 0,
            width: 100,
            height: 100,
            rotation: 0,
            src: url,
            fit: 'FIT'
          },
          {
            type: 'text',
            x: 0,
            y: 120,
            width: 100,
            height: 60,
            rotation: 0,
            text,
            font,
            color: '#111111',
            align: 'left'
          }
        ]
      }
    ]
  }
}
describe('current planner layer adapter', () => {
  it('counts a coordinated cutout crossing two clipped panels once', () => {
    const d = document()
    const column = (x: number) => ({
      x,
      y: 0,
      width: 100,
      height: 100,
      background: null,
      radius: 0,
      border: null,
      items: [image({ src: url, x: 0, width: 100, height: 100 })],
      bottom: 0
    })
    d.sections[0].items = [
      {
        type: 'row',
        gapBefore: 0,
        height: 100,
        keepOnPhone: false,
        columns: [column(0), column(100)]
      }
    ]
    const layer = {
      type: 'image' as const,
      x: 50,
      y: 0,
      width: 100,
      height: 100,
      rotation: 0,
      src: url,
      fit: 'FIT' as const
    }
    d.artworks = [
      { path: 's0.i0.c0.i0', background: '#ffffff', layers: [layer] },
      {
        path: 's0.i0.c1.i0',
        background: '#ffffff',
        layers: [{ ...layer, x: -50 }]
      }
    ]
    const p = gatePlanFromDocument(d, archive, facts)
    expect(p.sections[0].products).toHaveLength(1)
    expect(p.sections[0].images).toHaveLength(1)
  })
  it('blocks cutouts without product identity instead of silently exempting them from G2', () => {
    const a = structuredClone(archive)
    a.assets[0] = {
      ...a.assets[0],
      kind: 'cutout',
      details: { productId: null }
    }
    const p = gatePlanFromDocument(document(), a, facts)
    expect(p.unresolved).toContainEqual(
      expect.objectContaining({
        gate: 'G2',
        reason: expect.stringContaining('no unique catalog link')
      })
    )
  })
  it('ignores an artwork placeholder and inspects the real native image once', () => {
    const p = gatePlanFromDocument(document(), archive, facts)
    expect(p.sections[0].products).toHaveLength(1)
    expect(p.sections[0].images).toHaveLength(1)
  })
  it('does not mistake a percentage in a real product name for a discount', () => {
    expect(
      gatePlanFromDocument(document(), archive, facts).sections[0].texts[0]
        .percent
    ).toBeNull()
  })
  it('links an actual price to the only product in its native panel', () => {
    const p = gatePlanFromDocument(document('$20.00'), archive, facts)
    expect(p.sections[0].texts[0]).toMatchObject({
      priceMinor: 2000,
      productId: 'balm'
    })
  })
  it('detects filler and repeated native artwork across sections', () => {
    const d = document('USD'),
      second = structuredClone(d.sections[0])
    second.ordinal = 2
    d.sections.push(second)
    d.artworks!.push({ ...structuredClone(d.artworks![0]), path: 's1.i0' })
    const failures = checkClonePlan(
      gatePlanFromDocument(d, archive, facts),
      facts
    )
    expect(
      failures.some((f) => f.gate === 'G1' && f.reason.includes('used 2 times'))
    ).toBe(true)
    expect(
      failures.some((f) => f.gate === 'G3' && f.reason.includes('USD'))
    ).toBe(true)
  })
  it('does not silently accept an image outside the asset inventory', () => {
    const d = document()
    if (d.artworks![0].layers[0].type === 'image')
      d.artworks![0].layers[0].src = 'https://other.example/missing.png'
    expect(gatePlanFromDocument(d, archive, facts).unresolved).toHaveLength(1)
  })
})
