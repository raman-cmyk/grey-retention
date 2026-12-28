// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))

import {
  countedFindings,
  readCoverage,
  readCoverageInput,
  readDesign,
  readExamples,
  readGuidelines
} from './read'

/**
 * BDI-001: the checklist's reads apply the Brand book's rules: sample
 * findings never count for a real brand, the sample catalog is never the
 * brand's own, a logo or photos from another website are not his, the
 * owner's words count once approved, and expired codes do not count. A
 * failed read gives no checklist, never a broken page.
 */
const tenant = '00000000-0000-4000-8000-000000000101'
const run = '00000000-0000-4000-8000-000000000901'
type Result = { data?: unknown; count?: number; error: unknown }
type Call = { table: string; steps: [string, ...unknown[]][] }

/**
 * A session whose reads answer per table and filters: `answer` gets the
 * table and every step called on it (select, eq, is, not, order, limit).
 */
function db(answer: (call: Call) => Result) {
  const calls: Call[] = []
  const chain = (table: string) => {
    const call: Call = { table, steps: [] }
    calls.push(call)
    const link: Record<string, unknown> = {}
    for (const step of ['select', 'eq', 'is', 'not', 'order', 'limit'])
      link[step] = (...args: unknown[]) => {
        call.steps.push([step, ...args])
        return link
      }
    link.maybeSingle = async () => answer(call)
    // One page of rows.
    link.range = async (from: number, to: number) => {
      call.steps.push(['range', from, to])
      const result = answer(call)
      return Array.isArray(result.data)
        ? { ...result, data: result.data.slice(from, to + 1) }
        : result
    }
    link.then = (ok: (r: Result) => unknown, bad: (e: unknown) => unknown) =>
      Promise.resolve(answer(call)).then(ok, bad)
    return link
  }
  return { client: { from: chain } as never, calls }
}

const has = (call: Call, step: string, ...args: unknown[]) =>
  call.steps.some(
    ([s, ...a]) => s === step && JSON.stringify(a) === JSON.stringify(args)
  )

type Tables = Partial<Record<string, unknown>>
const real: Tables = {
  brand_profiles: {
    domain: 'www.cedarlane.example',
    positioning: 'Calm candles for small homes',
    voice: 'Warm and plain',
    revision: 4,
    approved_revision: 4,
    synthetic: false
  },
  brand_logos: {
    domain: 'cedarlane.example',
    on_light: 'https://cdn.example/logo.png',
    on_dark: null
  },
  brand_kits: { colors: ['#112233', '#abc', 'red'], fonts: ['Urbanist'] },
  catalog_status: { live: true },
  brand_offers: { max_discount_percent: 30 },
  discount_codes: [
    { expires_at: null },
    { expires_at: '2026-12-31T00:00:00Z' },
    { expires_at: '2026-11-01T00:00:00Z' },
    { expires_at: null, store_state: 'missing' }
  ],
  brand_findings: [
    { source: 'site', topic: 'free_shipping', pass: 'model', confidence: 0.9 },
    { source: 'ads', topic: 'promotion', pass: 'model', confidence: 0.8 },
    { source: 'site', topic: 'claim', pass: 'model', confidence: 0.4 },
    { source: 'site', topic: 'returns', pass: 'sample', confidence: 0.9 }
  ],
  brand_fonts: { domain: 'cedarlane.example', fonts: [{}, {}] },
  brand_photo_sets: { domain: 'cedarlane.example', run_id: run }
}

/** 35 products: 7 ranked, 30 with a photo; and two add-ons (ONB-202). */
const catalog = [
  ...Array.from({ length: 35 }, (_, i) => ({
    title: `Candle ${i}`,
    bestseller_rank: i < 7 ? i + 2 : null,
    image_url: i < 30 ? `https://cdn.example/${i}.jpg` : null
  })),
  {
    title: 'Package Protection',
    bestseller_rank: 1,
    image_url: 'https://cdn.example/shield.jpg'
  },
  {
    title: 'Gift Card',
    bestseller_rank: null,
    image_url: 'https://cdn.example/card.jpg'
  }
]

function answers(tables: Tables, fail?: string) {
  return (call: Call): Result => {
    if (call.table === fail) return { data: null, error: { code: '42501' } }
    if (call.table === 'products')
      return { data: tables.products ?? catalog, error: null }
    if (call.table === 'brand_photos')
      return { count: has(call, 'eq', 'kind', 'product') ? 9 : 4, error: null }
    return { data: tables[call.table] ?? null, error: null }
  }
}

const at = new Date('2026-12-07T12:00:00Z')

afterEach(() => vi.restoreAllMocks())

describe('readCoverageInput', () => {
  it('reads a real brand under the Brand book’s rules', async () => {
    const { client, calls } = db(answers(real))
    const input = await readCoverageInput(client, tenant, null, at)
    expect(input).toMatchObject({
      logo: { onLight: true, onDark: false },
      colors: 2,
      siteFonts: 2,
      kitFonts: 1,
      photos: { site: { product: 9, lifestyle: 4 }, catalog: 30 },
      products: { count: 35, bestsellers: 7, live: true },
      maxDiscount: 30,
      // The code that expired in November does not count, nor the one
      // Shopify does not know.
      codes: 2,
      owner: { positioning: 'approved', voice: 'approved' },
      sources: ['ads', 'site']
    })
    // Low-confidence and (for a real read) sample findings do not count.
    expect(Object.keys(input.topics).sort()).toEqual([
      'free_shipping',
      'promotion'
    ])
    // Only the featurable products of the real Klaviyo catalog are counted.
    const products = calls.filter((c) => c.table === 'products')
    expect(products).toHaveLength(1)
    for (const c of products) {
      expect(has(c, 'eq', 'tenant_id', tenant)).toBe(true)
      expect(has(c, 'eq', 'source', 'klaviyo')).toBe(true)
      expect(has(c, 'eq', 'synthetic', false)).toBe(true)
      expect(has(c, 'eq', 'featurable', true)).toBe(true)
    }
    // Every read is this workspace's.
    for (const c of calls) expect(has(c, 'eq', 'tenant_id', tenant)).toBe(true)
  })

  it('never takes a logo, fonts or photos from another website', async () => {
    const { client, calls } = db(
      answers({
        ...real,
        brand_profiles: {
          ...(real.brand_profiles as object),
          domain: 'new-shop.example'
        }
      })
    )
    const input = await readCoverageInput(client, tenant, null, at)
    expect(input.logo.onLight).toBe(false)
    expect(input.siteFonts).toBe(0)
    expect(input.photos.site).toEqual({ product: 0, lifestyle: 0 })
    expect(calls.some((c) => c.table === 'brand_photos')).toBe(false)
  })

  it('counts unapproved words as a draft, and the book’s as approved', async () => {
    const { client } = db(
      answers({
        ...real,
        brand_profiles: {
          ...(real.brand_profiles as object),
          revision: 5,
          approved_revision: 4
        }
      })
    )
    const input = await readCoverageInput(
      client,
      tenant,
      { owner: { positioning: '', voice: 'Warm' } },
      at
    )
    expect(input.owner).toEqual({ positioning: 'draft', voice: 'approved' })
  })

  it('never counts sample pictures in a sample workspace', async () => {
    const { client, calls } = db(
      answers({ ...real, catalog_status: { live: false } })
    )
    const input = await readCoverageInput(client, tenant, null, at)
    expect(input.products.live).toBe(false)
    expect(input.photos.catalog).toBe(0)
    const products = calls.filter((c) => c.table === 'products')
    expect(products).toHaveLength(1)
    for (const c of products) expect(has(c, 'eq', 'synthetic', true)).toBe(true)
  })

  it('counts every page of products, and fails when they cannot be read', async () => {
    const many = Array.from({ length: 501 }, (_, i) => ({
      title: `Candle ${i}`,
      bestseller_rank: null,
      image_url: null
    }))
    const { client } = db(answers({ ...real, products: many }))
    const input = await readCoverageInput(client, tenant, null, at)
    expect(input.products).toEqual({ count: 501, bestsellers: 0, live: true })
    expect(input.photos.catalog).toBe(0)
    await expect(
      readCoverageInput(db(answers(real, 'products')).client, tenant, null, at)
    ).rejects.toMatchObject({ code: '42501' })
  })

  it('counts no products before any catalog read', async () => {
    const { client, calls } = db(answers({ ...real, catalog_status: null }))
    const input = await readCoverageInput(client, tenant, null, at)
    expect(input.products).toEqual({ count: 0, bestsellers: 0, live: false })
    expect(calls.some((c) => c.table === 'products')).toBe(false)
  })
})

describe('countedFindings', () => {
  const sample = {
    source: 'site',
    topic: 'returns',
    pass: 'sample',
    confidence: 0.9
  }

  it('counts sample findings only in a sample workspace nobody read for real', () => {
    expect(
      countedFindings([sample], { catalogLive: false, synthetic: true }).topics
    ).toEqual({ returns: { count: 1, sources: ['site'] } })
    expect(
      countedFindings([sample], { catalogLive: false, synthetic: false })
        .sources
    ).toEqual([])
    expect(
      countedFindings([sample], { catalogLive: true, synthetic: true }).sources
    ).toEqual([])
  })
})

describe('readCoverage', () => {
  it('gives null, and logs only a code, when a read fails', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { client } = db(answers(real, 'brand_findings'))
    expect(await readCoverage(client, tenant, Promise.resolve(null))).toBeNull()
    expect(warn).toHaveBeenCalledTimes(1)
    expect(String(warn.mock.calls[0]![0])).toContain('"code":"42501"')
  })
})

describe('readExamples (BDI-002)', () => {
  const examples = [
    {
      id: 'e1',
      ref: 'MSG1',
      subject: 'Hello',
      sent_at: '2026-11-01T10:00:00Z',
      verdict: 'like',
      reason: 'Warm'
    },
    {
      id: 'e2',
      ref: 'GONE',
      subject: 'Old',
      sent_at: null,
      verdict: 'never',
      reason: 'Too loud'
    },
    { id: 'e3', ref: 'BAD', verdict: 'maybe' }
  ]
  const history = {
    sent: [
      { id: 'MSG1', subject: 'Hello', sentAt: '2026-11-01T10:00:00Z' },
      { id: 'MSG2', subject: 'New', sentAt: '2026-11-20T10:00:00.000Z' },
      { id: 'bad id!', subject: 'Skip', sentAt: '2026-11-21T10:00:00Z' }
    ]
  }

  it('marks which examples the writers read, and lists the sent emails newest first', async () => {
    const { client } = db((call) => ({
      data:
        call.table === 'brand_email_examples'
          ? examples
          : call.table === 'klaviyo_history'
            ? history
            : null,
      error: null
    }))
    const view = await readExamples(client, tenant)
    expect(view!.examples.map((e) => [e.id, e.use])).toEqual([
      ['e1', 'used'],
      ['e2', 'gone']
    ])
    expect(view!.choices.map((c) => c.id)).toEqual(['MSG2', 'MSG1'])
  })

  it('treats a history with no sent list as none', async () => {
    const { client } = db((call) => ({
      data: call.table === 'klaviyo_history' ? { sent: 'x' } : [],
      error: null
    }))
    expect(await readExamples(client, tenant)).toEqual({
      examples: [],
      choices: []
    })
  })

  it('gives null, and logs only a code, when a read fails', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { client } = db((call) =>
      call.table === 'klaviyo_history'
        ? { data: null, error: { code: '42501' } }
        : { data: [], error: null }
    )
    expect(await readExamples(client, tenant)).toBeNull()
    expect(String(warn.mock.calls[0]![0])).toContain('"code":"42501"')
  })
})

describe('readDesign (BDI-003)', () => {
  it('gives the saved choices, or the defaults unsaved when there is no row', async () => {
    const saved = db(() => ({
      data: {
        style: 'words',
        photos: 'full',
        text_emails: 'auto',
        revision: 3
      },
      error: null
    }))
    expect(await readDesign(saved.client, tenant)).toEqual({
      prefs: { style: 'words', photos: 'full', textEmails: 'auto' },
      saved: true,
      revision: 3
    })
    expect(has(saved.calls[0]!, 'eq', 'tenant_id', tenant)).toBe(true)
    const none = db(() => ({ data: null, error: null }))
    expect(await readDesign(none.client, tenant)).toEqual({
      prefs: { style: 'auto', photos: 'auto', textEmails: 'auto' },
      saved: false,
      revision: 0
    })
  })

  it('gives null, and logs only a code, when the read fails', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { client } = db(() => ({ data: null, error: { code: '42501' } }))
    expect(await readDesign(client, tenant)).toBeNull()
    expect(String(warn.mock.calls[0]![0])).toContain('"code":"42501"')
  })
})

describe('readGuidelines (BDI-004)', () => {
  it('lists the workspace files, newest first', async () => {
    const session = db(() => ({
      data: [
        {
          id: 'f1',
          name: 'Guide.pdf',
          pages: 12,
          bytes: 900,
          created_at: '2026-12-01T10:00:00Z'
        }
      ],
      error: null
    }))
    expect(await readGuidelines(session.client, tenant)).toEqual({
      files: [
        {
          id: 'f1',
          name: 'Guide.pdf',
          pages: 12,
          bytes: 900,
          addedAt: '2026-12-01T10:00:00Z'
        }
      ]
    })
    expect(session.calls[0]!.table).toBe('brand_guideline_files')
    expect(has(session.calls[0]!, 'eq', 'tenant_id', tenant)).toBe(true)
  })

  it('gives null when the read fails', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const session = db(() => ({ data: null, error: { code: '42P01' } }))
    expect(await readGuidelines(session.client, tenant)).toBeNull()
    warn.mockRestore()
  })
})
