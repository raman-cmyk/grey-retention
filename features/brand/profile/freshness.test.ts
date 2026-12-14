// @vitest-environment node
import { describe, expect, it } from 'vitest'
import {
  bookChanges,
  latestChange,
  maxChangeLines,
  readFreshness,
  sourceStates,
  type ReadRow
} from './freshness'

const row = (
  kind: string,
  status: string,
  at: string,
  checkpoint: unknown = {}
): ReadRow => ({
  kind: `brand.read_${kind}`,
  status,
  created_at: at,
  updated_at: at,
  checkpoint
})

describe('sourceStates', () => {
  it('names each source by its newest read', () => {
    const states = sourceStates([
      row('site', 'succeeded', '2026-12-01T10:00:00Z'),
      row('site', 'queued', '2026-12-08T10:00:00Z'),
      row('catalog', 'succeeded', '2026-12-07T10:00:00Z'),
      row('catalog', 'succeeded', '2026-12-08T09:00:00Z'),
      row('history', 'succeeded', '2026-12-01T10:00:00Z'),
      row('history', 'failed', '2026-12-08T08:00:00Z')
    ])
    const by = Object.fromEntries(states.map((s) => [s.key, s]))
    expect(by.site).toMatchObject({
      state: 'checking',
      at: '2026-12-01T10:00:00Z'
    })
    expect(by.catalog).toMatchObject({
      state: 'checked',
      at: '2026-12-08T09:00:00Z',
      every: 'week'
    })
    expect(by.history).toMatchObject({
      state: 'failed',
      at: '2026-12-08T08:00:00Z'
    })
    expect(states.every((s) => s.every === 'week')).toBe(true)
    expect(by.reviews).toMatchObject({ state: 'never', every: 'week' })
    // Keep the products-first source order while every source is weekly.
    expect(states.map((s) => s.key)).toEqual([
      'catalog',
      'site',
      'history',
      'reviews',
      'ads'
    ])
  })

  it('never calls a skipped ads read a check', () => {
    const [ads] = sourceStates([
      row('ads', 'succeeded', '2026-12-08T10:00:00Z', { state: 'skipped' })
    ]).filter((s) => s.key === 'ads')
    expect(ads).toMatchObject({ state: 'never' })
    const [read] = sourceStates([
      row('ads', 'succeeded', '2026-12-08T10:00:00Z', { state: 'ready' })
    ]).filter((s) => s.key === 'ads')
    expect(read).toMatchObject({ state: 'checked' })
  })
})

const book = (over: Record<string, unknown> = {}) => ({
  products: { count: 10, bestsellers: ['Field jacket'], newArrivals: [] },
  facts: { shipping: 'Free over $50' },
  observed: {
    offering: ['Outdoor layers.'],
    customers: { love: ['Warm'], worries: [] },
    marketing: [],
    sending: { sendsPerWeek: 2 }
  },
  strategy: { summary: 'old' },
  ...over
})

describe('bookChanges', () => {
  it('says nothing when only the strategist or the order changed', () => {
    expect(bookChanges(book(), book({ strategy: { summary: 'new' } }))).toEqual(
      []
    )
    expect(
      bookChanges(
        book({ facts: { a: 1, b: 2 } }),
        book({ facts: { b: 2, a: 1 } })
      )
    ).toEqual([])
  })

  it('names new products, facts, website, reviews and sending in plain lines', () => {
    const after = book({
      products: {
        count: 12,
        bestsellers: ['Field jacket', 'Trail cap'],
        newArrivals: ['Wool scarf']
      },
      facts: { shipping: 'Free over $75' },
      observed: {
        offering: ['Outdoor layers.', 'Now with a repair service.'],
        customers: { love: ['Warm'], worries: ['Runs small'] },
        marketing: [],
        sending: { sendsPerWeek: 3 }
      }
    })
    expect(bookChanges(book(), after)).toEqual([
      '2 new products (12 now)',
      'New best seller: Trail cap',
      'New arrival: Wool scarf',
      'Store details changed (like shipping, returns or prices)',
      'On your website: Now with a repair service.',
      'and 2 more changes'
    ])
    expect(bookChanges(book(), book({ products: { count: 9 } }))[0]).toBe(
      '1 product gone (9 now)'
    )
  })

  it('keeps every change to a few lines', () => {
    const after = book({
      observed: {
        offering: Array.from({ length: 20 }, (_, i) => `Line ${i}`),
        customers: {},
        sending: null
      }
    })
    expect(bookChanges(book(), after)).toHaveLength(maxChangeLines)
  })
})

describe('latestChange', () => {
  it('finds the newest book that changed something the owner would notice', () => {
    const books = [
      { version: 1, content: book(), created_at: '2026-12-01T00:00:00Z' },
      {
        version: 2,
        content: book({ products: { count: 11 } }),
        created_at: '2026-12-05T00:00:00Z'
      },
      // The strategist's reading of version 2: nothing new for the owner.
      {
        version: 3,
        content: book({ products: { count: 11 }, strategy: { summary: 'x' } }),
        created_at: '2026-12-06T00:00:00Z'
      }
    ]
    expect(latestChange(books)).toEqual({
      at: '2026-12-05T00:00:00Z',
      lines: ['1 new product (11 now)']
    })
    expect(latestChange(books.slice(0, 1))).toBeNull()
  })
})

describe('readFreshness', () => {
  type Query = { table: string; filters: [string, unknown][] }
  function database(fail?: string) {
    const queries: Query[] = []
    const from = (table: string) => {
      const q: Query = { table, filters: [] }
      queries.push(q)
      const chain = {
        select: () => chain,
        eq: (col: string, value: unknown) => {
          q.filters.push([col, value])
          return chain
        },
        order: () => chain,
        limit: async () => {
          const kind = q.filters.find(([c]) => c === 'kind')?.[1]
          if (fail && (kind === fail || table === fail))
            return { data: null, error: { code: 'PGRST301' } }
          if (table === 'brand_books') return { data: [], error: null }
          return kind === 'brand.read_site'
            ? {
                data: [
                  {
                    kind,
                    status: 'succeeded',
                    created_at: '2026-12-08T09:00:00Z',
                    updated_at: '2026-12-08T09:10:00Z',
                    checkpoint: {}
                  }
                ],
                error: null
              }
            : { data: [], error: null }
        }
      }
      return chain
    }
    return {
      queries,
      db: { from } as unknown as Parameters<typeof readFreshness>[0]
    }
  }

  it('reads each source on its own, only in the workspace', async () => {
    const { db, queries } = database()
    const fresh = await readFreshness(db, 't1')
    expect(queries.filter((q) => q.table === 'job_runs')).toHaveLength(5)
    for (const q of queries)
      expect(q.filters).toContainEqual(['tenant_id', 't1'])
    expect(fresh?.sources.find((s) => s.key === 'site')).toMatchObject({
      state: 'checked',
      at: '2026-12-08T09:10:00Z'
    })
    expect(fresh?.change).toBeNull()
  })

  it('is null when any part could not be read', async () => {
    expect(await readFreshness(database('brand.read_ads').db, 't1')).toBeNull()
    expect(await readFreshness(database('brand_books').db, 't1')).toBeNull()
  })
})
