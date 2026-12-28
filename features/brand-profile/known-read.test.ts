// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/logger', () => ({ logger: { warn: vi.fn() } }))
const cut = vi.hoisted(() => ({ readCutouts: vi.fn() }))
vi.mock('@/features/cutouts/store', () => cut)

import { readKnown } from './known-read'

/**
 * UI-BRAND-4: the Brand page's reads. Each part is read by itself; a part
 * that fails is named, never shown as empty; another website's logo and
 * photos are never this brand's.
 */
type Result = { data: unknown; error: unknown }
function db(tables: Record<string, Result>) {
  const chain = (result: Result) => {
    const link: Record<string, unknown> = {}
    for (const step of ['select', 'eq', 'is', 'order', 'limit'])
      link[step] = () => link
    link.maybeSingle = async () => result
    link.then = (done: (r: Result) => unknown) => done(result)
    return link
  }
  return {
    from: (table: string) => chain(tables[table] ?? { data: null, error: null })
  } as never
}
const ok = (data: unknown) => ({ data, error: null })
const tenant = '00000000-0000-4000-8000-000000000101'
const productRow = {
  id: 'p1',
  external_id: 'k1',
  title: 'Field jacket',
  url: 'https://cedarlane-store.com/p1',
  price_minor: 8900,
  currency: 'USD',
  compare_at_minor: null,
  compare_at_is_sale: false,
  image_url: 'https://cedarlane-store.com/p1.jpg',
  featurable: true,
  hidden_reason: null,
  units_30d: 12,
  units_90d: 40,
  bestseller_rank: 1,
  launched_at: null,
  new_arrival: false,
  stock: 5,
  stock_known: true
}
const full = {
  brand_profiles: ok({ domain: 'cedarlane-store.com', synthetic: false }),
  catalog_status: ok({ live: true, updated_at: '2026-12-07T09:00:00Z' }),
  brand_logos: ok({
    domain: 'cedarlane-store.com',
    on_light: 'https://cedarlane-store.com/logo.png',
    on_dark: 'http://cedarlane-store.com/insecure.png'
  }),
  brand_kits: ok({ colors: ['#1d3b2f', 'red'], fonts: ['Inter'] }),
  brand_fonts: ok({
    domain: 'cedarlane-store.com',
    fonts: [{ family: 'Canela', roles: ['heading'], kind: 'self-hosted' }]
  }),
  products: ok([productRow]),
  brand_photo_sets: ok({ domain: 'cedarlane-store.com', run_id: 'r1' }),
  brand_photos: ok([
    {
      url: 'https://cedarlane-store.com/life.jpg',
      kind: 'lifestyle',
      page: 'home',
      alt: 'On a trail'
    }
  ]),
  brand_findings: ok([
    {
      source: 'site',
      topic: 'returns',
      statement: 'Free returns.',
      value: {},
      pass: 'model',
      confidence: 0.9
    },
    {
      source: 'reviews',
      topic: 'customer_photo',
      statement: 'A customer photo.',
      value: {
        url: 'https://cedarlane-store.com/review.jpg',
        product: 'Jacket'
      },
      pass: 'code',
      confidence: 1
    }
  ]),
  brand_offers: ok({ max_discount_percent: 20 }),
  discount_codes: ok([
    { code: 'OLD', percent: 30, expires_at: '2020-01-01T00:00:00Z' },
    { code: 'WELCOME20', percent: 20, expires_at: null },
    // Shopify has no such code (SHOPIFY-ACCESS).
    { code: 'GONE', percent: 20, expires_at: null, store_state: 'missing' }
  ])
}

beforeEach(() => {
  cut.readCutouts.mockResolvedValue({ images: [], waiting: 0, failed: 0 })
})

describe('readKnown', () => {
  it('reads the cut-outs, each with its product name (IMG-CUT-001)', async () => {
    cut.readCutouts.mockResolvedValue({
      images: [
        {
          id: 'c1',
          url: 'https://db.test/cut/c1.png?token=t',
          productId: 'p1',
          source: 'https://cedarlane-store.com/p1.jpg'
        },
        {
          id: 'c2',
          url: 'https://db.test/cut/c2.png?token=t',
          productId: null,
          source: 'https://cedarlane-store.com/x.jpg'
        }
      ],
      waiting: 4,
      failed: 1
    })
    const known = await readKnown(db(full), tenant)
    expect(known.cutouts).toEqual({
      images: [
        { url: 'https://db.test/cut/c1.png?token=t', alt: 'Field jacket' },
        { url: 'https://db.test/cut/c2.png?token=t', alt: null }
      ],
      waiting: 4,
      failed: 1
    })
    cut.readCutouts.mockRejectedValue({ code: '42P01' })
    const failed = await readKnown(db(full), tenant)
    expect(failed.unread).toEqual(['cut-outs'])
    expect(failed.cutouts.images).toEqual([])
  })

  it('reads everything saved about the brand', async () => {
    const known = await readKnown(db(full), tenant)
    expect(known.unread).toEqual([])
    expect(known.logo).toEqual({
      onLight: 'https://cedarlane-store.com/logo.png',
      onDark: null,
      ownLight: false,
      ownDark: false
    })
    expect(known.colors).toEqual(['#1d3b2f'])
    expect(known.fonts).toEqual([{ family: 'Canela', use: 'Headings' }])
    expect(known.catalog).toEqual({
      live: true,
      store: false,
      syncedAt: '2026-12-07T09:00:00Z'
    })
    expect(known.products).toEqual([
      expect.objectContaining({
        title: 'Field jacket',
        price: '$89.00',
        sold30: 12,
        sold90: 40,
        rank: 1,
        stock: 5,
        image: 'https://cedarlane-store.com/p1.jpg'
      })
    ])
    expect(known.images.product.map((i) => i.url)).toEqual([
      'https://cedarlane-store.com/p1.jpg'
    ])
    expect(known.images.lifestyle).toEqual([
      { url: 'https://cedarlane-store.com/life.jpg', alt: 'On a trail' }
    ])
    expect(known.images.customer).toEqual([
      { url: 'https://cedarlane-store.com/review.jpg', alt: 'Jacket' }
    ])
    expect(known.facts).toEqual([
      { topic: 'returns', statement: 'Free returns.', source: 'site' }
    ])
    expect(known.maxDiscount).toBe(20)
    expect(known.codes).toEqual([
      { code: 'WELCOME20', percent: 20, expiresAt: null }
    ])
  })

  it('never shows a logo, fonts or site photos from another website', async () => {
    const known = await readKnown(
      db({
        ...full,
        brand_profiles: ok({
          domain: 'new-cedarlane-store.com',
          synthetic: false
        })
      }),
      tenant
    )
    expect(known.logo).toEqual({ onLight: null, onDark: null })
    expect(known.images.lifestyle).toEqual([])
    // The brand kit's own fonts are shown when the site gave none.
    expect(known.fonts).toEqual([
      { family: 'Inter', use: 'From your brand kit' }
    ])
  })

  it('never shows a sample customer photo for a real brand', async () => {
    const photo = (pass: string) => ({
      source: 'reviews',
      topic: 'customer_photo',
      statement: 'A customer photo.',
      value: { url: 'https://cedarlane-store.com/sample.jpg' },
      pass,
      confidence: 1
    })
    const known = await readKnown(
      db({
        ...full,
        catalog_status: ok(null),
        brand_findings: ok([photo('sample')])
      }),
      tenant
    )
    expect(known.images.customer).toEqual([])
  })

  it('names a part that could not be read and keeps the rest', async () => {
    const known = await readKnown(
      db({ ...full, products: { data: null, error: { code: '42501' } } }),
      tenant
    )
    expect(known.unread).toEqual(['products'])
    expect(known.products).toEqual([])
    expect(known.colors).toEqual(['#1d3b2f'])
    const none = await readKnown(
      db({ brand_profiles: { data: null, error: { code: '42501' } } }),
      tenant
    )
    expect(none.unread).toEqual(['brand'])
  })

  it('has no catalog until Klaviyo was read', async () => {
    const known = await readKnown(
      db({ ...full, catalog_status: ok(null) }),
      tenant
    )
    expect(known.catalog).toBeNull()
    expect(known.products).toEqual([])
  })
})
