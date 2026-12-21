// @vitest-environment node
import { describe, expect, it } from 'vitest'
import type { Store } from '@/features/email/build/ports'
import { cloneTenantConfigSchema } from '@/features/figma-design/clone-v2'
import {
  assertV9CatalogUnchanged,
  catalogProductsForV9
} from './product-catalog'
import { checkV9SceneRequests } from './product-assignments'
import {
  v9BakeHasText,
  v9ProductAuditIssues,
  v9ProductHtmlIssues
} from './product-html'

const site = 'https://brand.example'
const brand = {
  name: 'Brand',
  site,
  background: '#ffffff',
  ink: '#111111',
  accent: '#aaaaaa',
  dark: '#111111',
  font: 'Arial'
}
const store: Pick<Store, 'sample' | 'brand' | 'products'> = {
  sample: false,
  brand,
  products: [
    {
      id: 'balm',
      title: 'Honey Balm',
      price: '$29.00',
      image: `${site}/balm.png`,
      url: `${site}/products/balm`,
      featurable: true
    },
    {
      id: 'serum',
      title: 'Night Serum',
      price: '$39.00',
      image: `${site}/serum.png`,
      url: `${site}/products/serum`,
      featurable: true
    }
  ]
}
const labels = {
  balm: {
    title: 'Honey Balm',
    photoSha256: 'a'.repeat(64),
    lines: ['WITH RAW HONEY']
  },
  serum: {
    title: 'Night Serum',
    photoSha256: 'b'.repeat(64),
    lines: ['UNSCENTED']
  }
}
const selected = ['balm', 'serum']
const products = catalogProductsForV9(store, selected, labels)
const packshots = products.map((product, index) => ({
  node: `pack-${index}`,
  section: 1,
  url: `${site}/verified-${product.id}.png`,
  product,
  width: 140,
  height: 200
}))
const header = { subject: 'Evening routine', preview: 'Meet two favourites.' }
const image = (slot: (typeof packshots)[number]) =>
  `<a data-product="${slot.product.id}" href="${slot.product.url}"><img data-node="${slot.node}" src="${slot.url}" width="140" height="200" alt="${slot.product.name}"></a>`
const first = image(packshots[0]!)
const second = image(packshots[1]!)
const validate = (body: string, envelope = header) =>
  v9ProductHtmlIssues(
    `<div data-replica-section="1">${body}</div>`,
    envelope,
    products,
    packshots,
    brand.name
  )

describe('v9 product proof', () => {
  it('uses the current live product and rejects approval for a different variant', () => {
    expect(products.map((p) => [p.name, p.price, p.photos[0]])).toEqual([
      ['Honey Balm', '$29.00', `${site}/balm.png`],
      ['Night Serum', '$39.00', `${site}/serum.png`]
    ])
    expect(() =>
      catalogProductsForV9(store, selected, {
        ...labels,
        balm: ['WITH RAW HONEY']
      })
    ).toThrow('Confirm the exact packaging text and current catalog photo')
    const variant = {
      ...store,
      products: [
        { ...store.products[0]!, title: 'Honey Balm Mini' },
        store.products[1]!
      ]
    }
    expect(() => catalogProductsForV9(variant, selected, labels)).toThrow(
      'Honey Balm Mini'
    )
    expect(() =>
      catalogProductsForV9({ ...store, sample: true }, selected, labels)
    ).toThrow('live catalog')
  })

  it('uses packaging approved for this campaign only when its exact ID matches', () => {
    const scoped = { 'campaign-1:balm': labels.balm }
    expect(catalogProductsForV9(store, ['balm'], scoped, 'campaign-1')).toEqual(
      [products[0]]
    )
    expect(() =>
      catalogProductsForV9(store, ['balm'], scoped, 'campaign-2')
    ).toThrow('Confirm the exact packaging text and current catalog photo')
  })

  it('blocks even an exact catalog price when the campaign omits prices', () => {
    const correctPrice = `<a data-product="balm" href="${products[0]!.url}"><span data-product-price="balm">$29.00</span></a>`
    const html = `<div data-replica-section="1">${first}${second}${correctPrice}</div>`
    expect(
      v9ProductHtmlIssues(html, header, products, packshots, brand.name, true)
    ).toContain(
      'This campaign must omit prices, including verified catalog prices and reference price thresholds.'
    )
    expect(
      v9ProductHtmlIssues(html, header, products, packshots, brand.name)
    ).toEqual([])
  })

  it('keeps old settings readable while requiring new packaging evidence to run', () => {
    const shape = cloneTenantConfigSchema.shape.referenceV9
    expect(
      shape.parse({ productLabels: { balm: ['WITH RAW HONEY'] } })
        ?.productLabels
    ).toEqual({ balm: ['WITH RAW HONEY'] })
    expect(shape.safeParse({ productLabels: labels }).success).toBe(true)
  })

  it('rejects overlapping product destinations, identical packshots and stale price snapshots', () => {
    const overlap = {
      ...store,
      products: [
        store.products[0]!,
        {
          ...store.products[1]!,
          url: `${store.products[0]!.url}?utm_source=email`
        }
      ]
    }
    expect(() => catalogProductsForV9(overlap, selected, labels)).toThrow(
      'shares a product destination'
    )
    expect(() =>
      catalogProductsForV9(store, selected, {
        ...labels,
        serum: { ...labels.serum, photoSha256: labels.balm.photoSha256 }
      })
    ).toThrow('shares a product destination or packaging photo')
    expect(() =>
      assertV9CatalogUnchanged(products, [
        { ...products[0]!, price: '$35.00' },
        products[1]!
      ])
    ).toThrow('Honey Balm changed')
    expect(() => assertV9CatalogUnchanged(products, products)).not.toThrow()
  })

  it('checks the exact image, name, destination and price even when both are valid catalog items', () => {
    expect(
      validate(
        `${first}${second}<a data-product="balm" href="${products[0]!.url}"><span data-product-price="balm">$29.00</span></a>`
      )
    ).toEqual([])
    expect(
      validate(first.replace(packshots[0]!.url, packshots[1]!.url) + second)
    ).toContain(
      'Use the whole verified photo of Honey Balm in section 1, with its exact name and product link.'
    )
    expect(
      validate(first.replace(products[0]!.url, products[1]!.url) + second)
    ).toContain(
      'Section 1 has a product CTA without its exact catalog destination.'
    )
    expect(
      validate(
        `${first}${second}<a data-product="balm" href="${products[0]!.url}"><span data-product-price="balm">$39.00</span></a>`
      )
    ).toContain(
      'Section 1 has a price that differs from its product’s current catalog price.'
    )
    expect(validate(first)).toContain(
      'Section 1 must show the assigned Night Serum photo exactly once in slot pack-1.'
    )
  })

  it('catches split or fallback prices and keeps packaging out of bakes and backgrounds', () => {
    expect(validate(`${first}${second}<b>&#36;</b>39.00`)[0]).toMatch(
      /Bind every displayed product price/
    )
    expect(
      validate(`${first}${second}<!--[if mso]><p>£20</p><![endif]-->`)[0]
    ).toMatch(/Outlook fallback/)
    expect(
      validate(
        `${first}${second}<div style="background-image:url(${packshots[0]!.url})"></div>`
      )[0]
    ).toMatch(/unlinked background/)
    expect(v9BakeHasText('<b>Day cream</b>')).toBe(true)
    expect(
      v9BakeHasText('<div style="background:linear-gradient(red,blue)"></div>')
    ).toBe(false)
  })

  it('requires a separate pass over every surface and verifies that quoted evidence belongs to that item', () => {
    const build = {
      ...header,
      sections: [
        { ordinal: 1, purpose: 'Features', html: '<p>Made with raw honey.</p>' }
      ],
      limitations: [],
      bakes: []
    }
    const review = {
      pass: true,
      overall_score: 98,
      defining_details_check: [],
      sections: [],
      asset_actions: [],
      content_flags: [],
      product_audit: [
        { surface: 'subject', problems: [], claims: [] },
        { surface: 'preview', problems: [], claims: [] },
        {
          surface: 'section:1',
          problems: [],
          claims: [
            {
              product_id: 'serum',
              source: 'label' as const,
              quote: 'with raw honey',
              evidence: 'WITH RAW HONEY'
            }
          ]
        }
      ]
    }
    expect(v9ProductAuditIssues(build, review, products)[0]).toMatch(
      /unverified product evidence/
    )
    review.product_audit[2]!.claims[0]!.product_id = 'balm'
    expect(v9ProductAuditIssues(build, review, products)).toEqual([])
    review.product_audit.pop()
    expect(v9ProductAuditIssues(build, review, products)[0]).toMatch(
      /Product review is missing/
    )
  })

  it('refuses product references or generated packaging before any image request', () => {
    const image = {
      slot_id: 'scene',
      mode: 'generate' as const,
      reference_photo_ids: ['balm'],
      aspect_ratio: '1:1',
      prompt: 'A candlelit room.',
      safe_area: '',
      subject_size: '',
      label_text: [],
      crop_plan: {
        slot_box_px: { w: 600, h: 600 },
        zoom: 1,
        focal_point: { x: 0.5, y: 0.5 },
        fade_edge: null,
        note: ''
      },
      must_not: [],
      check_after: []
    }
    expect(() => checkV9SceneRequests({ images: [image] })).toThrow('packaging')
    expect(() =>
      checkV9SceneRequests({ images: [{ ...image, reference_photo_ids: [] }] })
    ).not.toThrow()
  })
})
