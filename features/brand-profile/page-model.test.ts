// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const auth = vi.hoisted(() => ({ requireRequestContext: vi.fn() }))
const freshnessRead = vi.hoisted(() => ({ readFreshness: vi.fn() }))
const supabase = vi.hoisted(() => ({ createClient: vi.fn() }))
const profile = vi.hoisted(() => ({ brandProfileData: vi.fn() }))
const knownRead = vi.hoisted(() => ({ readKnown: vi.fn() }))
vi.mock('@/features/auth/application/request-context', () => auth)
vi.mock('./freshness', () => freshnessRead)
vi.mock('@/lib/supabase/server', () => supabase)
vi.mock('./data', () => profile)
vi.mock('./known-read', () => knownRead)

import { emptyKnown } from './known'
import { brandBookPage, brandPage } from './page-model'

/**
 * UI-BRAND: the Brand page's and the Brand book page's reads. A Brand
 * book that could not be read is said so (with Try again), never shown as
 * "not written yet".
 */
const tenant = '00000000-0000-4000-8000-000000000101'
const context = {
  tenantId: tenant,
  tenantRole: 'owner',
  timezone: 'America/New_York'
}
type Result = { data: unknown; error: unknown }

/**
 * A session whose reads answer per table, whatever the filters (a table
 * not named answers with no rows).
 */
const identity = {
  revision: 7,
  approved_revision: 6,
  brand_name: 'Cedar Lane',
  domain: 'cedarlane.example',
  positioning: '',
  voice: '',
  prohibitions: ''
}

type Query = {
  table: string
  columns?: string
  filters: [string, unknown][]
  order: string[]
  pages: [number, number][]
}

function db(
  tables: Record<string, Result | Promise<Result>>,
  page?: (table: string, from: number, to: number) => Result | undefined
) {
  const queries: Query[] = []
  return {
    queries,
    from: (table: string) => {
      const query: Query = { table, filters: [], order: [], pages: [] }
      queries.push(query)
      const result = tables[table] ?? {
        data: table === 'brand_profiles' ? identity : [],
        error: null
      }
      const link: Record<string, unknown> = {
        select: (columns: string) => {
          query.columns = columns
          return link
        },
        eq: (column: string, value: unknown) => {
          query.filters.push([column, value])
          return link
        },
        is: () => link,
        order: (column: string) => {
          query.order.push(column)
          return link
        },
        limit: async () => result,
        maybeSingle: async () => result,
        range: async (from: number, to: number) => {
          query.pages.push([from, to])
          const override = page?.(table, from, to)
          if (override) return override
          const rows = await result
          return {
            ...rows,
            data: Array.isArray(rows.data)
              ? rows.data.slice(from, to + 1)
              : null
          }
        }
      }
      return link
    }
  }
}

const book = {
  version: 5,
  content: { facts: { returnDays: 30 } },
  written_by: 'brand-book@2',
  created_at: '2026-11-24T10:00:00Z'
}

beforeEach(() => {
  auth.requireRequestContext.mockResolvedValue(context)
  freshnessRead.readFreshness.mockResolvedValue(null)
  knownRead.readKnown.mockResolvedValue({ ...emptyKnown })
  profile.brandProfileData.mockResolvedValue({
    sections: [],
    unavailable: false,
    mismatches: []
  })
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.clearAllMocks()
})

describe('brandPage', () => {
  it('reads everything saved about the brand for the page (UI-BRAND-4)', async () => {
    const known = { ...emptyKnown, colors: ['#1d3b2f'] }
    knownRead.readKnown.mockResolvedValue(known)
    supabase.createClient.mockResolvedValue(db({}))
    const view = await brandPage()
    if (view.state !== 'ready') throw new Error('not ready')
    expect(view.known).toEqual(known)
    expect(view.name).toBe('Cedar Lane')
    expect(view.domain).toBe('cedarlane.example')
    expect(knownRead.readKnown).toHaveBeenCalledWith(expect.anything(), tenant)
  })

  it('reads the brand version and its history', async () => {
    supabase.createClient.mockResolvedValue(
      db({ brand_events: { data: [], error: null } })
    )
    const view = await brandPage()
    if (view.state !== 'ready') throw new Error('not ready')
    expect(view.brand).toEqual({ revision: 7, approvedRevision: 6 })
    expect(view.history).toEqual([])
  })

  it('says the history could not be read, and still shows the page', async () => {
    supabase.createClient.mockResolvedValue(
      db({ brand_events: { data: null, error: { code: '42P01' } } })
    )
    const view = await brandPage()
    if (view.state !== 'ready') throw new Error('not ready')
    expect(view.history).toBeNull()
  })

  it('is an error when the brand identity cannot be read', async () => {
    supabase.createClient.mockResolvedValue(
      db({ brand_profiles: { data: null, error: { code: '42501' } } })
    )
    expect((await brandPage()).state).toBe('error')
  })

  it('reads only Brand projections and keeps all paginated products and offers', async () => {
    const products = Array.from({ length: 501 }, (_, index) => ({
      id: `product-${index}`,
      title: `Product ${index}`,
      stock: index,
      source: 'klaviyo',
      synthetic: false,
      stock_observed_at: '2026-12-09T00:00:00Z'
    }))
    const offers = Array.from({ length: 501 }, (_, index) => ({
      id: `offer-${index}`,
      label: `Offer ${index}`,
      conditions: 'Eligible products',
      kind: 'percentage',
      depth_percent: 10,
      ends_at: '2026-12-31T00:00:00Z'
    }))
    const client = db({
      products: { data: products, error: null },
      offers: { data: offers, error: null }
    })
    supabase.createClient.mockResolvedValue(client)
    const view = await brandPage()
    if (view.state !== 'ready') throw new Error('not ready')
    expect(view.products).toHaveLength(501)
    expect(view.products.at(-1)).toMatchObject({
      id: 'product-500',
      stockCheckedAt: '2026-12-09T00:00:00Z'
    })
    expect(view.offers).toHaveLength(501)
    expect(view.offers.at(-1)).toMatchObject({
      id: 'offer-500',
      depthPercent: 10,
      endsAt: '2026-12-31T00:00:00Z'
    })
    expect(client.queries.map((query) => query.table)).not.toContain(
      'campaigns'
    )
    expect(client.queries.map((query) => query.table)).not.toContain(
      'audiences'
    )
    expect(client.queries.every((query) => query.columns !== '*')).toBe(true)
    expect(
      client.queries.every((query) =>
        query.filters.some(
          ([column, value]) => column === 'tenant_id' && value === tenant
        )
      )
    ).toBe(true)
    expect(
      client.queries.filter((query) => query.table === 'products')
    ).toEqual([
      expect.objectContaining({
        columns: 'id,title,stock,source,synthetic,stock_observed_at',
        order: ['title', 'id'],
        pages: [[0, 499]]
      }),
      expect.objectContaining({ order: ['title', 'id'], pages: [[500, 999]] })
    ])
    expect(
      client.queries.filter((query) => query.table === 'brand_profiles')
    ).toHaveLength(1)
  })

  it('never shows an add-on as a product (ONB-202)', async () => {
    supabase.createClient.mockResolvedValue(
      db({
        products: {
          data: ['Gift Card', 'Order Protection', 'Soy candle'].map(
            (title, id) => ({ id: `p${id}`, title })
          ),
          error: null
        }
      })
    )
    const view = await brandPage()
    if (view.state !== 'ready') throw new Error('not ready')
    expect(view.products.map((p) => p.title)).toEqual(['Soy candle'])
  })

  it('starts independent reads before the brand identity finishes', async () => {
    let finish!: (result: Result) => void
    const pending = new Promise<Result>((resolve) => {
      finish = resolve
    })
    const client = db({ brand_profiles: pending })
    supabase.createClient.mockResolvedValue(client)
    const opening = brandPage()
    await vi.waitFor(() => expect(knownRead.readKnown).toHaveBeenCalled())
    expect(client.queries.map((query) => query.table)).toEqual(
      expect.arrayContaining([
        'brand_profiles',
        'products',
        'offers',
        'brand_events'
      ])
    )
    expect(profile.brandProfileData).not.toHaveBeenCalled()
    expect(freshnessRead.readFreshness).toHaveBeenCalledWith(client, tenant)
    finish({ data: identity, error: null })
    expect((await opening).state).toBe('ready')
    expect(profile.brandProfileData).toHaveBeenCalledWith(tenant, identity)
  })

  it('does not show a partial catalog after a later page fails', async () => {
    const client = db(
      {
        products: {
          data: Array.from({ length: 500 }, (_, id) => ({ id })),
          error: null
        }
      },
      (table, from) =>
        table === 'products' && from === 500
          ? { data: null, error: { code: '42501' } }
          : undefined
    )
    supabase.createClient.mockResolvedValue(client)
    expect((await brandPage()).state).toBe('error')
  })

  it('uses the active member context on every read and preserves staff permissions', async () => {
    auth.requireRequestContext.mockResolvedValue({
      ...context,
      tenantId: 'different-tenant',
      tenantRole: 'staff'
    })
    const client = db({})
    supabase.createClient.mockResolvedValue(client)
    const view = await brandPage()
    expect(view.owner).toBe(false)
    expect(auth.requireRequestContext).toHaveBeenCalledWith('client')
    expect(
      client.queries.every((query) =>
        query.filters.some(
          ([column, value]) =>
            column === 'tenant_id' && value === 'different-tenant'
        )
      )
    ).toBe(true)
    expect(knownRead.readKnown).toHaveBeenCalledWith(client, 'different-tenant')
  })

  it('does not read persisted Brand data in demo mode or without a client', async () => {
    const client = db({})
    supabase.createClient.mockResolvedValue(client)
    vi.stubEnv('AUTH_MODE', 'demo')
    expect((await brandPage()).state).toBe('error')
    expect(client.queries).toEqual([])
    vi.stubEnv('AUTH_MODE', '')
    supabase.createClient.mockResolvedValue(null)
    expect((await brandPage()).state).toBe('error')
  })
})

describe('brandBookPage', () => {
  it('reads the book in words, or says it could not be read', async () => {
    supabase.createClient.mockResolvedValue(
      db({
        brand_profiles: {
          data: { revision: 7, approved_revision: 7 },
          error: null
        },
        brand_books: { data: [book], error: null }
      })
    )
    const view = await brandBookPage(context as never)
    if (view.state !== 'ready') throw new Error('not ready')
    expect(view.book?.facts).toEqual([
      { text: 'Returns within 30 days', own: false }
    ])
    expect(view.brand).toEqual({ revision: 7, approvedRevision: 7 })
    expect(view.rewrite).toBeNull()
    supabase.createClient.mockResolvedValue(
      db({
        brand_profiles: { data: null, error: null },
        brand_books: { data: null, error: { code: '42501' } }
      })
    )
    expect((await brandBookPage(context as never)).state).toBe('error')
  })

  it('reads the owner’s corrections and shows every part to the owner (UI-BRAND-2)', async () => {
    const tables = {
      brand_profiles: {
        data: { revision: 7, approved_revision: 7 },
        error: null
      },
      brand_books: { data: [book], error: null },
      brand_book_corrections: {
        data: [
          {
            id: 'c1',
            section: 'facts.returnDays',
            original: null,
            action: 'replace',
            value: '30',
            created_at: '2026-11-24T09:00:00Z'
          }
        ],
        error: null
      },
      job_runs: {
        data: [
          {
            status: 'running',
            updated_at: new Date().toISOString(),
            lease_until: new Date(Date.now() + 30_000).toISOString()
          }
        ],
        error: null
      }
    }
    supabase.createClient.mockResolvedValue(db(tables))
    const view = await brandBookPage(context as never)
    if (view.state !== 'ready') throw new Error('not ready')
    expect(view.book?.facts).toEqual([
      { text: 'Returns within 30 days', own: true }
    ])
    expect(view.book?.corrections.map((c) => c.text)).toEqual([
      'Returns within 30 days'
    ])
    expect(view.book?.seen).toHaveLength(6)
    expect(view.rewrite).toBe('writing')
    // Staff see only the parts with lines.
    const staff = await brandBookPage({
      ...context,
      tenantRole: 'staff'
    } as never)
    expect(staff.state === 'ready' && staff.book?.seen).toEqual([])
    // Corrections that cannot be read: the page says it could not open.
    supabase.createClient.mockResolvedValue(
      db({
        ...tables,
        brand_book_corrections: { data: null, error: { code: '42501' } }
      })
    )
    expect((await brandBookPage(context as never)).state).toBe('error')
  })
})
