import { copyStyle } from '@/features/copy-styles/styles'
import { photoKey } from './site/photos'
import { describe, expect, it, vi } from 'vitest'
import type { Correction } from '@/features/onboarding/brand-book-corrections'
import type { CatalogEntry } from '@/features/onboarding/catalog/read'
import { claimsSafetyPhrases } from '@/features/onboarding/claims-safety'
import type { Finding } from '@/features/onboarding/findings'
import { sampleStoreFrom } from '@/features/email-build/ports'
import { logger } from '@/lib/logger'

vi.mock('server-only', () => ({}))
const reads = vi.hoisted(() => ({
  timezone: vi.fn(async () => 'Australia/Sydney'),
  catalog: vi.fn(async () => [] as CatalogEntry[]),
  findings: vi.fn(async () => [] as Finding[]),
  corrections: vi.fn(async () => [] as Correction[])
}))
vi.mock('@/features/strategy/offers', () => ({
  workspaceTimezone: reads.timezone
}))
vi.mock('@/features/onboarding/catalog/read', async (real) => ({
  ...(await real<object>()),
  listCatalog: reads.catalog
}))
vi.mock('@/features/onboarding/findings', async (real) => ({
  ...(await real<object>()),
  listFindings: reads.findings
}))
vi.mock('@/features/onboarding/brand-book-corrections', async (real) => ({
  ...(await real<object>()),
  listCorrections: reads.corrections
}))

const {
  correctedIndustry,
  ownStoreSource,
  planStore,
  storeForPlan,
  storeFrom
} = await import('./store-source')

const tenantId = '00000000-0000-4000-8000-000000000101'
let n = 0
const entry = (amount: number, over: Partial<CatalogEntry> = {}) => {
  n++
  return {
    id: `p${n}`,
    externalId: `k${n}`,
    title: `Shirt ${n}`,
    url: `https://shop.example/p/${n}`,
    price: `$${amount.toFixed(2)}`,
    amount,
    currency: 'USD',
    compareAt: null,
    image: `https://shop.example/i/${n}.jpg`,
    featurable: true,
    hiddenReason: null,
    unitsSold30d: 0,
    unitsSold90d: 0,
    bestsellerRank: null,
    launchedAt: null,
    newArrival: false,
    stock: null,
    ...over
  } satisfies CatalogEntry
}
const found = (
  topic: string,
  value: Record<string, unknown>,
  over: Record<string, unknown> = {},
  page: string | null = null
) =>
  ({
    topic,
    value,
    source: 'site',
    statement: `${topic} statement`,
    evidence: {
      url: 'https://shop.example/page',
      quote: `${topic} quote`,
      ...(page ? { page } : {})
    },
    confidence: 0.9,
    pass: 'model',
    ...over
  }) as unknown as Finding
/** REL-ONB2 part d: a founder's note the Site reader kept, marked whole. */
const founderNote = (quote: string, over: Record<string, unknown> = {}) =>
  found(
    'founder',
    { name: 'Maya Lee', role: 'Founder' },
    {
      evidence: {
        url: 'https://www.shop.example/pages/about',
        quote,
        page: 'about',
        whole: true
      },
      createdAt: '2026-11-17T08:00:00.000Z',
      ...over
    }
  )
/** REL-ONB2 part e: three photos customers posted with their reviews. */
const customerPhotos = (over: Record<string, unknown> = {}) =>
  [1, 2, 3].map(
    (n) =>
      ({
        topic: 'customer_photo',
        source: 'reviews',
        statement: 'A photo a customer posted with their review.',
        value: {
          url: `https://judgeme.imgix.net/cedar/${n}.jpg`,
          page: 'https://shop.example/p/1'
        },
        evidence: { ref: 'review-data:https://shop.example/p/1' },
        confidence: 0.9,
        pass: 'code',
        ...over
      }) as unknown as Finding
  )
const sells = (statement: string, over: Record<string, unknown> = {}) =>
  found('offering', {}, { statement, ...over })
const said = (quote: string) =>
  ({
    topic: 'customer_words',
    source: 'reviews',
    statement: 'Customers say the fabric feels soft.',
    value: {},
    evidence: { url: 'https://shop.example/p/1', quote },
    confidence: 0.8,
    pass: 'model'
  }) as unknown as Finding
const band = (min: number, max: number, pass = 'model') =>
  found('price_band', { min, max, currency: 'USD' }, { pass })
let c = 0
const correction = (over: Partial<Correction>): Correction => ({
  id: `c${++c}`,
  section: 'facts.returnDays',
  original: null,
  action: 'replace',
  value: '60',
  createdAt: '2026-11-15T10:00:00Z',
  ...over
})
type Parts = Parameters<typeof storeFrom>[0]
const parts = (over: Partial<Parts> = {}): Parts => ({
  brandName: 'Cedar Lane',
  domain: 'Shop.Example',
  kit: { colors: ['#ffffff', '#111111', '#2a6f4e'], fonts: ['Inter'] },
  timezone: 'Australia/Sydney',
  status: { live: true, currency: 'USD' },
  catalog: [60, 75, 89, 95].map((a) => entry(a)),
  findings: [
    sells('Vitamin supplements for runners'),
    found('returns', { days: 30 }, {}, 'returns'),
    found(
      'free_shipping',
      { kind: 'over', amount: 75, currency: 'USD' },
      {},
      'shipping'
    ),
    said('the fabric is so soft')
  ],
  corrections: [],
  ...over
})

describe('the same store read again (REL-STO)', () => {
  it('gives the same store, and so the same fingerprint, when its findings and catalog come back in another order', async () => {
    const { storeFingerprint } = await import('@/features/email-build/steps')
    // Two equally sure lines of what the brand sells: the read order must
    // not pick the industry (nor its claims list).
    const tied = [
      sells('Hand-poured soy candles and home fragrance'),
      sells('Organic skincare serums and face creams')
    ]
    const first = parts({ findings: [...tied, ...parts().findings] })
    const again = parts({
      findings: [...first.findings].reverse(),
      catalog: [...first.catalog].reverse()
    })
    const a = storeFrom(first)
    const b = storeFrom(again)
    expect(b.industry).toBe(a.industry)
    expect(b.facts).toEqual(a.facts)
    expect(storeFingerprint(b)).toBe(storeFingerprint(a))
  })
})

describe('storeFrom (ONB-057b part 2)', () => {
  it('gives a real store’s products their cut-outs, never a sample’s, and the fingerprint ignores them (IMG-CUT-002)', async () => {
    const { storeFingerprint } = await import('@/features/email-build/steps')
    const given = parts()
    const id = given.catalog[0]!.id
    const key = photoKey(given.catalog[0]!.image!)
    const cut = (image: string) => [
      { productId: id, sourceKey: key, image, width: 374, height: 913 },
      {
        productId: 'not-in-the-catalog',
        sourceKey: key,
        image,
        width: 400,
        height: 400
      }
    ]
    const a = storeFrom({ ...given, cutouts: cut('https://db.test/a?token=1') })
    expect(a.products.find((p) => p.id === id)?.cutout).toEqual({
      image: 'https://db.test/a?token=1',
      width: 374,
      height: 913
    })
    expect(a.products.filter((p) => p.cutout)).toHaveLength(1)
    // The same store with another link, or with none: the same fingerprint.
    const b = storeFrom({ ...given, cutouts: cut('https://db.test/a?token=2') })
    expect(storeFingerprint(b)).toBe(storeFingerprint(a))
    expect(storeFingerprint(storeFrom(given))).toBe(storeFingerprint(a))
    const sample = storeFrom({
      ...given,
      status: { ...given.status, live: false },
      cutouts: cut('https://db.test/a?token=1')
    })
    expect(sample.products.some((p) => p.cutout)).toBe(false)
    // A cut-out of a photo the product no longer shows is not used.
    const stale = storeFrom({
      ...given,
      cutouts: cut('https://db.test/a?token=1').map((c) => ({
        ...c,
        sourceKey: 'another-photo'
      }))
    })
    expect(stale.products.some((p) => p.cutout)).toBe(false)
  })

  it('builds from the store’s own products, brand, facts, industry and customer words', () => {
    const given = parts()
    const store = storeFrom(given)
    expect(store.sample).toBe(false)
    expect(store.industry).toBe('supplements')
    expect(store.timezone).toBe('Australia/Sydney')
    expect(store.brand).toMatchObject({
      name: 'Cedar Lane',
      site: 'https://shop.example',
      font: 'Inter',
      background: '#ffffff',
      ink: '#111111',
      accent: '#2a6f4e'
    })
    expect(store.products.map((p) => p.title)).toEqual(
      given.catalog.map((e) => e.title)
    )
    expect(store.products[0]).toMatchObject({
      price: '$60.00',
      image: given.catalog[0]!.image,
      url: given.catalog[0]!.url,
      featurable: true
    })
    expect(store.facts).toMatchObject({
      returnDays: 30,
      freeShipping: { over: 75 },
      deliveryDays: null,
      guaranteeDays: null
    })
    // The industry's risky claims are banned for the writer.
    expect(store.facts.bannedPhrases).toEqual(
      expect.arrayContaining(claimsSafetyPhrases('supplements'))
    )
    expect(store.customerWords).toEqual(['the fabric is so soft'])
  })

  it('lets the owner’s correction win over what the readers found', () => {
    const store = storeFrom(
      parts({
        corrections: [
          correction({}),
          correction({
            section: 'facts.freeShipping',
            action: 'remove',
            value: null
          })
        ]
      })
    )
    expect(store.facts.returnDays).toBe(60)
    expect(store.facts.freeShipping).toBeNull()
  })

  it('takes the industry from what the brand sells as the owner corrected it', () => {
    const findings = [
      sells('Vitamin supplements for runners'),
      sells('Linen clothing for travel', { confidence: 0.7 })
    ]
    const store = storeFrom(
      parts({
        findings,
        corrections: [
          correction({
            section: 'offering',
            original: 'vitamin  supplements for runners',
            action: 'replace',
            value: 'Linen dresses for summer'
          })
        ]
      })
    )
    expect(correctedIndustry(findings, [])).toBe('supplements')
    expect(store.industry).toBe('apparel')
    // His own added line comes first; a removed line gives way to the next.
    expect(
      correctedIndustry(findings, [
        correction({
          section: 'offering',
          action: 'add',
          value: 'Linen clothing for travel and home.'
        })
      ])
    ).toBe('apparel')
    expect(
      correctedIndustry(findings, [
        correction({
          section: 'offering',
          original: 'Vitamin supplements for runners',
          action: 'remove',
          value: null
        })
      ])
    ).toBe('apparel')
    expect(correctedIndustry([], [])).toBe('other')
  })

  it('leaves out products without a photo, or with a price the check doubts', () => {
    const catalog = [
      ...[60, 75, 89, 95, 99].map((a) => entry(a)),
      entry(89, { image: null }),
      // A hundred times the usual price: a typo, never shown.
      entry(8900)
    ]
    const store = storeFrom(parts({ catalog }))
    expect(store.products).toHaveLength(5)
    expect(store.products.some((p) => p.price === '$8900.00')).toBe(false)
    expect(store.products.every((p) => p.image)).toBe(true)
  })

  it('shows no prices at all when the catalog is on another scale from the website', () => {
    const store = storeFrom(
      parts({
        // The website sells at about a hundredth of the catalog's prices.
        catalog: [6000, 7500, 8900, 9500, 9900].map((a) => entry(a)),
        findings: [band(50, 90), band(60, 100)]
      })
    )
    expect(store.products).toEqual([])
  })

  it('never counts the sample rules’ findings for a live store, its prices included', () => {
    const store = storeFrom(
      parts({
        catalog: [6000, 7500, 8900, 9500, 9900].map((a) => entry(a)),
        findings: [
          sells('Linen clothing for travel', { pass: 'sample' }),
          found('returns', { days: 30 }, { pass: 'sample' }, 'returns'),
          // The sample's price levels would make this catalog look 100x off.
          band(50, 90, 'sample'),
          band(60, 100, 'sample')
        ]
      })
    )
    expect(store.industry).toBe('other')
    expect(store.facts.returnDays).toBeNull()
    expect(store.products).toHaveLength(5)
  })

  it('says it is the sample while the catalog came from the fake Klaviyo', () => {
    const fake = { live: false, currency: 'USD' }
    const sampleOnly = storeFrom(
      parts({
        status: fake,
        findings: [sells('Linen clothing for travel', { pass: 'sample' })]
      })
    )
    expect(sampleOnly.sample).toBe(true)
    // The sample rules' own finding counts while nothing was read live.
    expect(sampleOnly.industry).toBe('apparel')
    // A model's finding means a live read: the sample rules' no longer count.
    const mixed = storeFrom(
      parts({
        status: fake,
        findings: [
          sells('Linen clothing for travel', { pass: 'sample' }),
          sells('Vitamin supplements for runners', { confidence: 0.5 })
        ]
      })
    )
    expect(mixed.sample).toBe(true)
    expect(mixed.industry).toBe('supplements')
  })

  it('uses no free-shipping amount when the store’s currency is not known', () => {
    const store = storeFrom(parts({ status: { live: true, currency: null } }))
    expect(store.facts.freeShipping).toBeNull()
    expect(store.facts.returnDays).toBe(30)
  })

  it('shows the logos the Site reader kept from this same website (ONB-060b)', () => {
    const logos = {
      domain: 'shop.example',
      onLight: 'https://cdn.example/logo-dark.png',
      onDark: 'https://cdn.example/logo-white.png'
    }
    expect(storeFrom(parts({ logos })).brand).toMatchObject({
      logo: 'https://cdn.example/logo-dark.png',
      logoOnDark: 'https://cdn.example/logo-white.png'
    })
    // Its www. address is the same website.
    expect(
      storeFrom(parts({ domain: 'www.shop.example', logos })).brand.logo
    ).toBe('https://cdn.example/logo-dark.png')
    // Only one found: the other stays unset (the name is shown there).
    const light = storeFrom(parts({ logos: { ...logos, onDark: null } }))
    expect(light.brand.logoOnDark).toBeUndefined()
    // A picture Klaviyo cannot import is never shown.
    expect(
      storeFrom(
        parts({
          logos: { ...logos, onLight: 'https://cdn.example/logo-dark.svg' }
        })
      ).brand.logo
    ).toBeUndefined()
    // Read from the website before the owner changed it: none.
    for (const brand of [
      storeFrom(parts({ domain: 'new-shop.example', logos })).brand,
      storeFrom(parts({ domain: 'not a domain', logos })).brand,
      storeFrom(parts({ logos: null })).brand
    ]) {
      expect(brand.logo).toBeUndefined()
      expect(brand.logoOnDark).toBeUndefined()
    }
  })

  it('has calm defaults for a brand with no kit, name or valid site', () => {
    const store = storeFrom(
      parts({ brandName: '  ', domain: 'not a domain', kit: null })
    )
    expect(store.brand).toMatchObject({
      name: 'Your brand',
      site: '',
      font: '',
      background: '#fafafa',
      ink: '#121212'
    })
  })

  it('gives "Create email" the store’s own reviews, from this website only, and nothing the sample store has (REL-ONB2)', async () => {
    const cosy = 'So cosy on cold mornings, and it washes well.'
    const started = 'We started Cedar Lane in a small workshop in 2016.'
    const page = 'https://shop.example/p/1'
    const material = [
      found(
        'review_platform',
        { name: 'Judge.me', verified: true },
        {
          source: 'reviews'
        }
      ),
      found(
        'quotable_review',
        { author: 'Priya Shah', url: page, rating: 5 },
        {
          source: 'reviews',
          evidence: { url: page, quote: cosy }
        }
      ),
      found(
        'offering',
        {},
        {
          evidence: {
            url: 'https://www.shop.example/pages/about',
            quote: started,
            page: 'about'
          }
        }
      )
    ]
    const own = (over: Partial<Parts> = {}) =>
      storeFrom(
        parts({ findings: [...parts().findings, ...material], ...over })
      )
    // The about page's words are no founder's note (part a has none).
    expect(own().confirmed).toEqual({
      reviews: [{ quote: cosy, author: 'Priya S.', rating: 5 }]
    })
    // Read before the owner changed his website, or none: no material.
    for (const domain of ['new-shop.example', 'not a domain'])
      expect(own({ domain })).not.toHaveProperty('confirmed')
    expect(storeFrom(parts())).not.toHaveProperty('confirmed')
    // The sample store keeps none.
    expect(
      await sampleStoreFrom('2026-11-16').read(tenantId)
    ).not.toHaveProperty('confirmed')
  })

  it('heads "Create email" with a lifestyle photo the Site reader kept from this same website (REL-ONB2 part c)', () => {
    const cdn = 'https://cdn.shopify.com/s/files/1'
    const sitePhotos = (domain: string) => ({
      domain,
      photos: [
        {
          url: `${cdn}/hills.jpg`,
          kind: 'lifestyle',
          alt: 'A walk in the hills at dusk'
        }
      ]
    })
    // The catalog's pictures are on Shopify's file host, as a store's are.
    const catalog = parts().catalog.map((e, i) =>
      i === 0 ? { ...e, image: `${cdn}/knit.jpg` } : e
    )
    const live = (over: Partial<Parts> = {}) =>
      storeFrom(
        parts({ status: { live: true, currency: 'USD' }, catalog, ...over })
      )
    for (const domain of ['shop.example', 'www.shop.example'])
      expect(live({ sitePhotos: sitePhotos(domain) }).confirmed).toEqual({
        lifestylePhoto: {
          image: `${cdn}/hills.jpg`,
          alt: 'A walk in the hills at dusk'
        }
      })
    // Read from the website before the owner changed it, or none kept.
    expect(
      live({ sitePhotos: sitePhotos('old-shop.example') })
    ).not.toHaveProperty('confirmed')
    expect(live({ sitePhotos: null })).not.toHaveProperty('confirmed')
    // A catalog picture among the photos is never the hero.
    expect(
      live({
        sitePhotos: {
          domain: 'shop.example',
          photos: [
            { url: `${cdn}/knit.jpg`, kind: 'lifestyle', alt: null },
            ...sitePhotos('shop.example').photos
          ]
        }
      }).confirmed?.lifestylePhoto?.image
    ).toBe(`${cdn}/hills.jpg`)
  })

  it('gives "Create email" the founder’s own note from this website’s About page, never the sample rules’ (REL-ONB2 part d2)', () => {
    const note = 'I’m Maya Lee. I started Cedar Lane in my spare room in 2016.'
    const own = (
      over: Partial<Parts> = {},
      extra: Record<string, unknown> = {}
    ) =>
      storeFrom(
        parts({
          findings: [...parts().findings, founderNote(note, extra)],
          ...over
        })
      )
    expect(own().confirmed).toEqual({
      founder: { name: 'Maya Lee', role: 'Founder', note: [note] }
    })
    // Read before the owner changed his website: no note.
    expect(own({ domain: 'new-shop.example' })).not.toHaveProperty('confirmed')
    // A live store never counts the sample rules'.
    expect(own({}, { pass: 'sample' })).not.toHaveProperty('confirmed')
  })

  it('gives the writers the style the owner chose (COPY-STYLE-001)', () => {
    expect(storeFrom(parts())).not.toHaveProperty('writingStyle')
    expect(
      storeFrom(parts({ ownVoice: copyStyle('bold')!.voice })).writingStyle
    ).toMatchObject({ name: 'Bold' })
  })

  it('gives "Create email" the photos customers posted with reviews on this website, never the sample’s (REL-ONB2 part e)', () => {
    const photos = (over: Partial<Parts> = {}, extra = {}) =>
      storeFrom(
        parts({
          findings: [...parts().findings, ...customerPhotos(extra)],
          ...over
        })
      ).confirmed?.customerPhotos
    expect(photos()).toEqual(
      [1, 2, 3].map((n) => ({
        image: `https://judgeme.imgix.net/cedar/${n}.jpg`,
        alt: "A customer's photo"
      }))
    )
    // Read before the owner changed his website: none.
    expect(photos({ domain: 'new-shop.example' })).toBeUndefined()
    // A sample workspace never has any.
    expect(
      photos({ status: { live: false, currency: 'USD' } }, { pass: 'sample' })
    ).toBeUndefined()
  })
})

type Answer = { data: unknown; error: unknown }
function fakeDb(answers: Record<string, Answer>) {
  const asked: [string, ...unknown[]][] = []
  const from = (table: string) => {
    const chain = {
      select: (cols: string) => (asked.push([table, cols]), chain),
      eq: (...a: unknown[]) => (asked.push([table, 'eq', ...a]), chain),
      order: (...a: unknown[]) => (asked.push([table, 'order', ...a]), chain),
      limit: async (...a: unknown[]) => (
        asked.push([table, 'limit', ...a]),
        answers[table] ?? { data: [], error: null }
      ),
      maybeSingle: async () => answers[table] ?? { data: null, error: null }
    }
    return chain
  }
  return { db: { from } as never, asked }
}
const failed = { data: null, error: { code: 'PGRST000' } }

describe('ownStoreSource (ONB-057b part 2)', () => {
  const status = (over: Record<string, unknown> = {}): Answer => ({
    data: { live: true, currency: 'USD', ...over },
    error: null
  })
  const own = {
    brand_profiles: {
      data: { brand_name: 'Cedar Lane', domain: 'shop.example' },
      error: null
    },
    brand_kits: { data: parts().kit, error: null },
    brand_logos: {
      data: {
        domain: 'shop.example',
        on_light: 'https://cdn.example/logo.png',
        on_dark: null
      },
      error: null
    }
  }

  it('reads the workspace’s own store, only its own rows', async () => {
    reads.catalog.mockResolvedValueOnce([...parts().catalog])
    reads.findings.mockResolvedValueOnce([...parts().findings])
    reads.corrections.mockResolvedValueOnce([correction({})])
    const { db, asked } = fakeDb({ catalog_status: status(), ...own })
    const store = await ownStoreSource(db).read(tenantId)
    expect(store).toMatchObject({
      sample: false,
      industry: 'supplements',
      brand: {
        name: 'Cedar Lane',
        site: 'https://shop.example',
        logo: 'https://cdn.example/logo.png'
      }
    })
    expect(store.brand.logoOnDark).toBeUndefined()
    expect(store.facts.returnDays).toBe(60)
    expect(store.products).toHaveLength(4)
    // A live store never shows the fake Klaviyo's products.
    expect(reads.catalog).toHaveBeenLastCalledWith(db, tenantId, {
      featurableOnly: true,
      synthetic: false
    })
    expect(reads.findings).toHaveBeenCalledWith(db, tenantId)
    expect(reads.corrections).toHaveBeenCalledWith(db, tenantId)
    expect(asked.filter((a) => a[1] === 'eq')).toEqual([
      ['catalog_status', 'eq', 'tenant_id', tenantId],
      ['brand_profiles', 'eq', 'tenant_id', tenantId],
      ['brand_kits', 'eq', 'tenant_id', tenantId],
      ['brand_logos', 'eq', 'tenant_id', tenantId],
      ['klaviyo_history', 'eq', 'tenant_id', tenantId],
      ['brand_voice_samples', 'eq', 'tenant_id', tenantId],
      ['brand_never_words', 'eq', 'tenant_id', tenantId],
      // BDI-002: the emails the owner marked.
      ['brand_email_examples', 'eq', 'tenant_id', tenantId],
      ['brand_photo_sets', 'eq', 'tenant_id', tenantId],
      // Pick #3: the website's fonts (`brandFonts` checks the website).
      ['brand_profiles', 'eq', 'tenant_id', tenantId],
      ['brand_fonts', 'eq', 'tenant_id', tenantId],
      // PICK-006: the website's design tokens (`brandTokens` checks it too).
      ['brand_profiles', 'eq', 'tenant_id', tenantId],
      ['brand_tokens', 'eq', 'tenant_id', tenantId],
      // BDI-003: the owner's design preferences.
      ['brand_design_preferences', 'eq', 'tenant_id', tenantId],
      // GROS-FOOTER-001: the chosen footer and its profile links.
      ['brand_footers', 'eq', 'tenant_id', tenantId],
      ['brand_design_socials', 'eq', 'tenant_id', tenantId],
      // IMG-CUT-002: the products' finished cut-outs.
      ['product_cutouts', 'eq', 'tenant_id', tenantId],
      ['product_cutouts', 'eq', 'state', 'done'],
      // UI-BRAND-6: the owner's own main color and font.
      ['brand_kits', 'eq', 'tenant_id', tenantId],
      ['brand_fonts', 'eq', 'tenant_id', tenantId],
      // ONB-NEW-001: how his text emails read.
      ['setup_choices', 'eq', 'tenant_id', tenantId],
      // UI-BRAND-12: where his tone sliders stand.
      ['brand_tone', 'eq', 'tenant_id', tenantId],
      // BRAND-RULES-001: his own do's and don'ts.
      ['agent_memory_rules', 'eq', 'tenant_id', tenantId],
      ['agent_memory_rules', 'eq', 'source', 'owner_rule'],
      ['agent_memory_rules', 'eq', 'status', 'active'],
      // UI-BRAND-11: the photos the owner hid.
      ['brand_hidden_photos', 'eq', 'tenant_id', tenantId]
    ])
    // None kept: the brand kit's font, as before.
    expect(store.fonts).toBeUndefined()
    // None kept: GROS's defaults, each marked so.
    expect(store.tokens?.['radius.button']).toEqual({
      value: 8,
      source: 'default'
    })
  })

  it('carries the owner’s hard rules, bans their words, and never builds without them (BRAND-RULES-001)', async () => {
    const rule = {
      id: 'r1',
      kind: 'dont',
      rule: "Never say “don't miss out”.",
      blocked_words: ["don't miss out"],
      revision: 1
    }
    const read = async (answer: Answer) => {
      reads.catalog.mockResolvedValueOnce([...parts().catalog])
      reads.findings.mockResolvedValueOnce([...parts().findings])
      reads.corrections.mockResolvedValueOnce([])
      return ownStoreSource(
        fakeDb({
          catalog_status: status(),
          ...own,
          agent_memory_rules: answer
        }).db
      ).read(tenantId)
    }
    const store = await read({ data: [rule], error: null })
    expect(store.ownerRules).toEqual([
      expect.objectContaining({ kind: 'dont', words: ["don't miss out"] })
    ])
    // Written with either apostrophe.
    expect(store.facts.bannedPhrases.slice(0, 2)).toEqual([
      "don't miss out",
      'don’t miss out'
    ])
    // The migration is a moment later than the app: no rules yet.
    expect(
      (await read({ data: null, error: { code: '42703' } })).ownerRules
    ).toBeUndefined()
    await expect(read(failed)).rejects.toMatchObject({ code: 'PGRST000' })
  })

  it('carries the website’s kept fonts for the studio, and builds without them when they cannot be read (pick #3)', async () => {
    const fonts = [
      {
        family: 'Fraunces',
        roles: ['heading'],
        kind: 'google',
        files: [
          {
            url: 'https://fonts.gstatic.com/s/fraunces/v1/a.woff2',
            format: 'woff2',
            weight: 600,
            italic: false,
            unicodeRange: null
          }
        ]
      }
    ]
    const brandFonts = (over: Partial<Answer> = {}) => ({
      brand_fonts: {
        data: { domain: 'shop.example', fonts },
        error: null,
        ...over
      }
    })
    const read = async (answers: Record<string, Answer>) => {
      reads.catalog.mockResolvedValueOnce([...parts().catalog])
      reads.findings.mockResolvedValueOnce([...parts().findings])
      reads.corrections.mockResolvedValueOnce([])
      const { db } = fakeDb({ catalog_status: status(), ...own, ...answers })
      return ownStoreSource(db).read(tenantId)
    }
    expect((await read(brandFonts())).fonts).toEqual([
      {
        family: 'Fraunces',
        roles: ['heading'],
        faces: [
          {
            family: 'Fraunces',
            url: 'https://fonts.gstatic.com/s/fraunces/v1/a.woff2',
            weight: 600,
            italic: false
          }
        ]
      }
    ])
    // Read from another website (the owner changed it): none.
    expect(
      (
        await read({
          brand_fonts: {
            data: { domain: 'old-shop.example', fonts },
            error: null
          }
        })
      ).fonts
    ).toBeUndefined()
    // A failed read: the store is still made, with the kit's font.
    const store = await read(brandFonts({ data: null, error: failed.error }))
    expect(store.fonts).toBeUndefined()
    expect(store.brand.name).toBe('Cedar Lane')
  })

  it('reads the kept set’s own lifestyle photos, and makes the store without them when they cannot be read (REL-ONB2 part c)', async () => {
    const cdn = 'https://cdn.shopify.com/s/files/1'
    const hills = {
      url: `${cdn}/hills.jpg`,
      kind: 'lifestyle',
      alt: 'A walk in the hills',
      source: 'page'
    }
    const photos = {
      brand_photo_sets: {
        data: { domain: 'shop.example', run_id: 'run-7' },
        error: null
      },
      brand_photos: { data: [hills], error: null }
    }
    // The catalog's pictures are on Shopify's file host, as a store's are.
    const catalog = parts().catalog.map((e, i) =>
      i === 0 ? { ...e, image: `${cdn}/knit.jpg` } : e
    )
    const warn = vi.spyOn(logger, 'warn')
    const read = async (answers: Record<string, Answer>) => {
      reads.catalog.mockResolvedValueOnce([...catalog])
      reads.findings.mockResolvedValueOnce([...parts().findings])
      reads.corrections.mockResolvedValueOnce([])
      const made = fakeDb({ catalog_status: status(), ...own, ...answers })
      return { store: await ownStoreSource(made.db).read(tenantId), ...made }
    }
    const { store, asked } = await read(photos)
    expect(store.confirmed).toEqual({
      lifestylePhoto: { image: `${cdn}/hills.jpg`, alt: 'A walk in the hills' }
    })
    // The kept set's own lifestyle photos, in page order, at most 50.
    expect(asked.filter((a) => a[0] === 'brand_photos')).toEqual([
      ['brand_photos', 'url,kind,alt,source'],
      ['brand_photos', 'eq', 'tenant_id', tenantId],
      ['brand_photos', 'eq', 'run_id', 'run-7'],
      ['brand_photos', 'eq', 'kind', 'lifestyle'],
      ['brand_photos', 'order', 'position', { ascending: true }],
      ['brand_photos', 'limit', 50]
    ])
    // A read that fails (even with rows) leaves the store whole, said in
    // the log, with no photo hero.
    const boom = { code: 'PGRST000' }
    for (const broken of [
      {
        ...photos,
        brand_photo_sets: { data: photos.brand_photo_sets.data, error: boom }
      },
      { ...photos, brand_photos: { data: [hills], error: boom } }
    ]) {
      warn.mockClear()
      const { store: without } = await read(broken)
      expect(without).not.toHaveProperty('confirmed')
      expect(without.products).toHaveLength(4)
      expect(warn).toHaveBeenCalledWith(
        'Lifestyle photos unreadable for the email',
        { code: 'PGRST000' }
      )
    }
    // UI-BRAND-11: a photo the owner hid (at any size) is never the hero,
    // and when his choices cannot be read no site photo is used.
    const { store: hidden } = await read({
      ...photos,
      brand_hidden_photos: {
        data: [{ photo_key: 'cdn.shopify.com/s/files/1/hills.jpg' }],
        error: null
      }
    })
    expect(hidden).not.toHaveProperty('confirmed')
    warn.mockClear()
    const { store: unknown } = await read({
      ...photos,
      brand_hidden_photos: { data: null, error: boom }
    })
    expect(unknown).not.toHaveProperty('confirmed')
    expect(unknown.products).toHaveLength(4)
    expect(warn).toHaveBeenCalledWith(
      'Hidden photos unreadable for the email',
      { code: 'PGRST000' }
    )
    warn.mockRestore()
  })

  it('reads the founder’s note with the workspace’s own findings (REL-ONB2 part d2)', async () => {
    const note = 'I started Cedar Lane in my spare room in 2016.'
    reads.catalog.mockResolvedValueOnce([...parts().catalog])
    reads.findings.mockResolvedValueOnce([
      ...parts().findings,
      founderNote(note)
    ])
    reads.corrections.mockResolvedValueOnce([])
    const { db } = fakeDb({ catalog_status: status(), ...own })
    const store = await ownStoreSource(db).read(tenantId)
    expect(reads.findings).toHaveBeenLastCalledWith(db, tenantId)
    expect(store.confirmed).toEqual({
      founder: { name: 'Maya Lee', role: 'Founder', note: [note] }
    })
  })

  it('reads customers’ photos with the workspace’s own findings (REL-ONB2 part e)', async () => {
    reads.catalog.mockResolvedValueOnce([...parts().catalog])
    reads.findings.mockResolvedValueOnce([
      ...parts().findings,
      ...customerPhotos()
    ])
    reads.corrections.mockResolvedValueOnce([])
    const { db } = fakeDb({ catalog_status: status(), ...own })
    const store = await ownStoreSource(db).read(tenantId)
    expect(reads.findings).toHaveBeenLastCalledWith(db, tenantId)
    expect(store.confirmed?.customerPhotos).toHaveLength(3)
  })

  it('gives the writers the phrases the owner takes out, apart from the banned ones (PIC-29 part 2c)', async () => {
    const history = (live: boolean) => ({
      data: { live, sent: [] },
      error: null
    })
    const row = (phrase: string, state = 'never') => ({
      phrase,
      state,
      removed: 3,
      kept: 0,
      instead: []
    })
    const never = {
      data: [row('truly amazing'), row("it's magic"), row('kinda', 'watched')],
      error: null
    }
    const live = fakeDb({
      catalog_status: status(),
      ...own,
      klaviyo_history: history(true),
      brand_never_words: never
    })
    const store = await ownStoreSource(live.db).read(tenantId)
    // Never-used only, one spelling each; never added to the banned list.
    expect(store.neverWords).toEqual(['truly amazing', "it's magic"])
    expect(store.facts.bannedPhrases).not.toContain('truly amazing')
    // The sample account's list on a live store, no history, or an
    // unreadable list: none.
    for (const answers of <Record<string, Answer>[]>[
      { klaviyo_history: history(false), brand_never_words: never },
      { brand_never_words: never },
      { klaviyo_history: history(true), brand_never_words: failed }
    ]) {
      const { db } = fakeDb({ catalog_status: status(), ...own, ...answers })
      expect((await ownStoreSource(db).read(tenantId)).neverWords).toBe(
        undefined
      )
    }
  })

  it('gives the writers the owner’s example emails of the same history only (BDI-002)', async () => {
    const sentEmail = (id: string) => ({
      id,
      campaignId: null,
      name: null,
      subject: 'A note',
      preview: null,
      sentAt: '2026-10-01T10:00:00.000Z',
      offer: false,
      collecting: false,
      abTest: false,
      strategy: 'static',
      recipients: null,
      opens: null,
      clicks: null,
      orders: null,
      revenue: null,
      revenuePerRecipient: null,
      openRate: null,
      clickRate: null,
      unsubscribeRate: null
    })
    const history = (live: boolean) => ({
      data: { live, sent: ['MsgA01', 'MsgA02'].map(sentEmail) },
      error: null
    })
    const example = (ref: string, verdict: string, reason: string) => ({
      id: `00000000-0000-4000-8000-0000000e${ref.slice(-4)}`,
      ref,
      subject: `Subject ${ref}`,
      sent_at: '2026-10-01T10:00:00Z',
      verdict,
      reason
    })
    const examples = {
      data: [
        example('MsgA01', 'like', 'Short and personal'),
        example('MsgA02', 'never', 'Too loud'),
        // Not in this history (an older read, another account): left out.
        example('MsgZZZ9', 'like', 'Old one')
      ],
      error: null
    }
    const live = fakeDb({
      catalog_status: status(),
      ...own,
      klaviyo_history: history(true),
      brand_email_examples: examples
    })
    expect(
      (await ownStoreSource(live.db).read(tenantId)).ownerExamples
    ).toEqual({
      likes: [{ subject: 'Subject MsgA01', why: 'Short and personal' }],
      never: [{ subject: 'Subject MsgA02', why: 'Too loud' }]
    })
    // The sample account's history on a live store, no history, or an
    // unreadable list: none.
    for (const answers of <Record<string, Answer>[]>[
      { klaviyo_history: history(false), brand_email_examples: examples },
      { brand_email_examples: examples },
      { klaviyo_history: history(true), brand_email_examples: failed }
    ]) {
      const { db } = fakeDb({ catalog_status: status(), ...own, ...answers })
      expect((await ownStoreSource(db).read(tenantId)).ownerExamples).toBe(
        undefined
      )
    }
  })

  it('carries the owner’s design preferences, the photo choice on the brand (BDI-003)', async () => {
    const saved = fakeDb({
      catalog_status: status(),
      ...own,
      brand_design_preferences: {
        data: { style: 'pictures', photos: 'framed', text_emails: 'never' },
        error: null
      }
    })
    const store = await ownStoreSource(saved.db).read(tenantId)
    expect(store.design).toEqual({
      style: 'pictures',
      photos: 'framed',
      textEmails: 'never'
    })
    expect(store.brand.photos).toBe('framed')
    // None saved, or an unreadable row: GROS chooses, as before.
    for (const answer of [
      { data: null, error: null },
      { data: null, error: { code: '42501' } }
    ]) {
      const { db } = fakeDb({
        catalog_status: status(),
        ...own,
        brand_design_preferences: answer
      })
      const plain = await ownStoreSource(db).read(tenantId)
      expect(plain.design).toBeUndefined()
      expect(plain.brand.photos).toBeUndefined()
    }
  })

  it('gives the Letter writer the founder’s voice, from the same account as its catalog (PIC-23 part 3b)', async () => {
    const letter = {
      message_id: 'MsgA08',
      text: 'Hi [first name],\n\nI started Cedar Lane in my garage with one sewing machine and a lot of stubbornness. Every shirt still gets checked by hand before it ships.\n\nThank you for being here. If you ever have a question, just hit reply. I read every one.\n\nWarmly,\nMaya',
      weight: 3,
      words: 45,
      sent_at: '2026-10-01T10:00:00Z'
    }
    const sentEmail = (id: string) => ({
      id,
      campaignId: `C${id}`,
      name: null,
      subject: 'A note from our founder',
      preview: null,
      sentAt: '2026-10-01T10:00:00.000Z',
      offer: false,
      collecting: false,
      abTest: false,
      strategy: 'static',
      recipients: 900,
      opens: 300,
      clicks: 20,
      orders: 1,
      revenue: 50,
      revenuePerRecipient: 0.05,
      openRate: 0.33,
      clickRate: 0.02,
      unsubscribeRate: 0
    })
    const history = (live: boolean, ids = ['MsgA08']) => ({
      data: { live, sent: ids.map(sentEmail) },
      error: null
    })
    const samples = { data: [letter], error: null }
    const live = fakeDb({
      catalog_status: status(),
      ...own,
      klaviyo_history: history(true),
      brand_voice_samples: samples
    })
    const voice = (await ownStoreSource(live.db).read(tenantId)).founderVoice
    expect(voice).toMatchObject({
      greeting: 'Hi,',
      signoff: 'Warmly,',
      writesAs: 'I'
    })
    // The store's own name may be in an example; no other capitalised word.
    expect(voice!.examples[0]).toBe(
      'I started Cedar Lane in my garage with one sewing machine and a lot of stubbornness.'
    )
    // A live store never writes in the sample account's founder's voice,
    // and an unreadable history or samples give no voice.
    for (const answers of <Record<string, Answer>[]>[
      { klaviyo_history: history(false), brand_voice_samples: samples },
      // A sample of an email this history does not hold (an earlier read's,
      // or another account's): never the voice.
      {
        klaviyo_history: history(true, ['MsgB01']),
        brand_voice_samples: samples
      },
      { klaviyo_history: history(true, []), brand_voice_samples: samples },
      { klaviyo_history: failed, brand_voice_samples: samples },
      { brand_voice_samples: samples },
      { klaviyo_history: history(true), brand_voice_samples: failed }
    ]) {
      const { db } = fakeDb({ catalog_status: status(), ...own, ...answers })
      expect((await ownStoreSource(db).read(tenantId)).founderVoice).toBe(
        undefined
      )
    }
  })

  it('gives the subject line lab the store’s past subjects, from the same account as its catalog (PIC-26 part 2)', async () => {
    const sentEmail = {
      id: 'MsgA01',
      campaignId: 'CmpA01',
      name: null,
      subject: 'Ready for the weekend?',
      preview: null,
      sentAt: '2026-10-01T10:00:00.000Z',
      offer: false,
      collecting: false,
      abTest: false,
      strategy: 'static',
      recipients: 900,
      opens: 300,
      clicks: 20,
      orders: 1,
      revenue: 50,
      revenuePerRecipient: 0.05,
      openRate: 0.33,
      clickRate: 0.02,
      unsubscribeRate: 0
    }
    const snapshot = {
      currency: 'USD',
      timezone: 'UTC',
      sendsPerWeek: 1,
      usualSendTime: '10:00',
      sent: [sentEmail],
      scheduled: [],
      flows: [],
      audiences: [],
      flowsRead: true,
      window: { sentDays: 365, sentCap: 300, flowDays: 90 },
      parts: {
        sent: true,
        scheduled: true,
        audiences: true,
        campaignReport: true,
        flows: true,
        flowReport: true,
        lists: true,
        segments: true
      }
    }
    const history = (live: boolean) => ({
      data: { live, sent: snapshot.sent },
      error: null
    })
    const live = fakeDb({
      catalog_status: status(),
      ...own,
      klaviyo_history: history(true)
    })
    expect((await ownStoreSource(live.db).read(tenantId)).pastSubjects).toEqual(
      [{ subject: 'Ready for the weekend?', recipients: 900, openRate: 0.33 }]
    )
    // Only the sent emails of the history are read, never the whole snapshot.
    expect(live.asked).toContainEqual([
      'klaviyo_history',
      'live,sent:snapshot->sent'
    ])
    // A live store never learns from the sample account's emails.
    const sampled = fakeDb({
      catalog_status: status(),
      ...own,
      klaviyo_history: history(false)
    })
    expect(
      (await ownStoreSource(sampled.db).read(tenantId)).pastSubjects
    ).toBeUndefined()
    // An unreadable history leaves the lab to its rules of thumb.
    const broken = fakeDb({
      catalog_status: status(),
      ...own,
      klaviyo_history: failed
    })
    expect(
      (await ownStoreSource(broken.db).read(tenantId)).pastSubjects
    ).toBeUndefined()
  })

  it('reads only the fake Klaviyo’s products while the catalog was read fake', async () => {
    const { db } = fakeDb({ catalog_status: status({ live: false }) })
    const store = await ownStoreSource(db).read(tenantId)
    expect(store.sample).toBe(true)
    expect(reads.catalog).toHaveBeenLastCalledWith(db, tenantId, {
      featurableOnly: true,
      synthetic: true
    })
    // No brand rows yet: calm defaults.
    expect(store.brand).toMatchObject({ name: 'Your brand', site: '' })
  })

  it('has no store for a workspace whose catalog was never read, reading nothing else', async () => {
    reads.catalog.mockClear()
    const { db, asked } = fakeDb({})
    await expect(ownStoreSource(db).read(tenantId)).rejects.toMatchObject({
      code: 'plan_store_changed'
    })
    expect(asked.every(([table]) => table === 'catalog_status')).toBe(true)
    expect(reads.catalog).not.toHaveBeenCalled()
  })

  it('shows the name when the logos cannot be read, never failing "Create email"', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    reads.catalog.mockResolvedValueOnce([...parts().catalog])
    reads.findings.mockResolvedValueOnce([...parts().findings])
    reads.corrections.mockResolvedValueOnce([])
    const { db } = fakeDb({
      catalog_status: status(),
      ...own,
      brand_logos: failed
    })
    const store = await ownStoreSource(db).read(tenantId)
    expect(store.brand.logo).toBeUndefined()
    expect(store.brand.name).toBe('Cedar Lane')
    expect(JSON.stringify(warn.mock.calls)).toContain('Brand logos unreadable')
  })

  it('throws a read that fails', async () => {
    for (const answers of [
      { catalog_status: failed } as Record<string, Answer>,
      { catalog_status: status(), brand_profiles: failed },
      { catalog_status: status(), brand_kits: failed }
    ])
      await expect(
        ownStoreSource(fakeDb(answers).db).read(tenantId)
      ).rejects.toMatchObject({ code: 'PGRST000' })
    reads.corrections.mockRejectedValueOnce({ code: 'too_many_corrections' })
    await expect(
      ownStoreSource(fakeDb({ catalog_status: status() }).db).read(tenantId)
    ).rejects.toMatchObject({ code: 'too_many_corrections' })
  })
})

describe('storeForPlan (ONB-057b part 2)', () => {
  it('builds a plan made from the sample on the sample store, whatever the catalog', async () => {
    const { db, asked } = fakeDb({
      catalog_status: { data: { live: true, currency: 'USD' }, error: null }
    })
    const store = await storeForPlan(
      db,
      { own: false, sample: true },
      '2026-11-16'
    ).read(tenantId)
    expect(store.sample).toBe(true)
    expect(store.products.length).toBeGreaterThan(0)
    expect(asked).toEqual([])
  })

  it('builds a plan made from the workspace’s own data on its own store', async () => {
    const { db, asked } = fakeDb({
      catalog_status: { data: { live: true, currency: 'USD' }, error: null }
    })
    const store = await storeForPlan(
      db,
      { own: true, sample: false },
      '2026-11-16'
    ).read(tenantId)
    expect(store.sample).toBe(false)
    expect(asked[0]).toEqual(['catalog_status', 'live,currency'])
  })
})

describe('planStore (ONB-057b part 2)', () => {
  const job = { tenant_id: tenantId, run_id: 'run-1' }
  it('reads this workspace’s plan, and counts a plan without the flags as the sample store’s', async () => {
    const plan = (data: unknown) =>
      fakeDb({ strategy_runs: { data, error: null } }).db
    expect(await planStore(plan({ own: true, sample: false }), job)).toEqual({
      own: true,
      sample: false
    })
    expect(await planStore(plan({ own: true, sample: true }), job)).toEqual({
      own: true,
      sample: true
    })
    expect(await planStore(plan({ own: null, sample: null }), job)).toEqual({
      own: false,
      sample: true
    })
    const missing = fakeDb({})
    expect(await planStore(missing.db, job)).toEqual({
      own: false,
      sample: true
    })
    expect(missing.asked).toEqual([
      ['strategy_runs', 'own:plan->own,sample:plan->sample'],
      ['strategy_runs', 'eq', 'tenant_id', tenantId],
      ['strategy_runs', 'eq', 'id', 'run-1']
    ])
    await expect(
      planStore(fakeDb({ strategy_runs: failed }).db, job)
    ).rejects.toMatchObject({ code: 'PGRST000' })
  })
})
