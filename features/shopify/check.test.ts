// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
import { ShopifyError } from '@/lib/providers/shopify/errors'
import {
  SampleShopifyStore,
  sampleShop
} from '@/lib/providers/shopify/sample-store'
import { checkCode, checkStore, runShopifyChecks } from './check'
import type { OpenStore } from './connection'

const sample = {
  SHOPIFY_MODE: 'sample',
  GREY_LOCAL_E2E: '1'
} as unknown as NodeJS.ProcessEnv
const codes = [
  { id: 'c1', code: 'WELCOME10' },
  { id: 'c2', code: 'SAVE20' },
  { id: 'c3', code: 'NOPE' }
]
const products = ['7001', '7003', '9999', 'gid-like', null].map((id) => ({
  external_id: id
}))

function database(
  options: { from?: string | null; due?: string[][]; failing?: string } = {}
) {
  const due = [...(options.due ?? [])]
  const filters: string[] = []
  const orders: string[] = []
  const rpc = vi.fn(async (name: string, args: unknown) => {
    void args
    if (name === 'claim_shopify_checks')
      return { data: due.shift() ?? [], error: null }
    if (name === 'record_shopify_check')
      return { data: { products: 2, codes: 3 }, error: null }
    return { data: null, error: null }
  })
  const from = (table: string) => {
    const answer =
      table === options.failing
        ? { data: null, error: { code: 'XX000' } }
        : {
            data:
              table === 'discount_codes'
                ? codes
                : table === 'products'
                  ? products
                  : {
                      store_domain:
                        options.from === undefined
                          ? sampleShop.domain
                          : options.from
                    },
            error: null
          }
    const chain = {
      select: () => chain,
      eq: (column: string, value: string) => (
        filters.push(`${table}.${column}=${value}`),
        chain
      ),
      is: () => chain,
      order: (column: string, how: { nullsFirst?: boolean }) => (
        orders.push(`${table}.${column}${how.nullsFirst ? ' first' : ''}`),
        chain
      ),
      limit: async () => answer,
      maybeSingle: async () => answer
    }
    return chain
  }
  return { rpc, filters, orders, db: { rpc, from } as never }
}
const opened = (ask?: OpenStore['store']['ask']) => async () => ({
  store: ask ? { ask } : new SampleShopifyStore(),
  domain: sampleShop.domain,
  live: false,
  currency: 'USD',
  revision: 4
})
const recorded = (rpc: ReturnType<typeof database>['rpc']) =>
  rpc.mock.calls.find((c) => c[0] === 'record_shopify_check')?.[1] as {
    expected: number
    stock: { id: string; stock: number | null }[] | null
    codes: { id: string; state: string; percent: number | null }[]
  }
beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.spyOn(console, 'log').mockImplementation(() => {})
})
afterEach(() => vi.restoreAllMocks())

describe('checking a store', () => {
  it('saves how many are left, the prices, and whether each code works', async () => {
    const { db, rpc, filters, orders } = database()
    expect(await checkStore(db, 'tenant-1', { open: opened() })).toEqual({
      state: 'checked',
      products: 2,
      codes: 3,
      whole: true
    })
    const saved = recorded(rpc)
    expect(saved.expected).toBe(4)
    expect(saved.stock).toEqual([
      // Deleted in Shopify: sold out until the next catalog read removes it.
      { id: '9999', stock: 0, priceMinor: null, currency: null },
      { id: '7001', stock: 24, priceMinor: 8900, currency: 'USD' },
      { id: '7003', stock: 0, priceMinor: 4500, currency: 'USD' }
    ])
    expect(saved.codes.map((c) => [c.id, c.state, c.percent])).toEqual([
      ['c1', 'active', 10],
      ['c2', 'active', 15],
      ['c3', 'missing', null]
    ])
    // Every read is of this workspace alone.
    for (const table of ['discount_codes', 'products', 'catalog_status'])
      expect(filters).toContain(`${table}.tenant_id=tenant-1`)
    // The longest unasked first, so a short run always gets on.
    expect(orders).toEqual([
      'discount_codes.store_checked_at first',
      'products.stock_observed_at first',
      'products.bestseller_rank'
    ])
  })

  it('leaves a product Shopify does not know alone when it came from elsewhere', async () => {
    // From Klaviyo, or from the store that was connected before.
    for (const from of [null, 'before.myshopify.com']) {
      const { db, rpc } = database({ from })
      await checkStore(db, 't', { open: opened() })
      expect(recorded(rpc).stock?.map((s) => s.id)).toEqual(['7001', '7003'])
    }
  })

  it('saves nothing without a store, or when it cannot be read', async () => {
    const none = database()
    expect(await checkStore(none.db, 't', { open: async () => null })).toEqual({
      state: 'none'
    })
    for (const [kind, state] of [
      ['rejected', 'expired'],
      ['unavailable', 'failed']
    ] as const) {
      const { db, rpc } = database()
      expect(
        await checkStore(db, 't', {
          open: opened(async () => {
            throw new ShopifyError(kind)
          })
        })
      ).toEqual({ state })
      expect(recorded(rpc)).toBeUndefined()
    }
    const broken = database({ failing: 'products' })
    expect(await checkStore(broken.db, 't', { open: opened() })).toEqual({
      state: 'failed'
    })
    expect(recorded(broken.rpc)).toBeUndefined()
  })

  it('asks only while there is time, and leaves the rest as it was', async () => {
    const { db, rpc } = database()
    let now = 0
    const store = new SampleShopifyStore()
    expect(
      await checkStore(db, 't', {
        now: () => now,
        open: opened(async (document, variables) => {
          now += 20_000
          return store.ask(document, variables)
        })
      })
    ).toMatchObject({ state: 'checked', whole: false })
    // The codes took all the time: no product is called sold out for it.
    expect(recorded(rpc).codes).toHaveLength(3)
    expect(recorded(rpc).stock).toEqual([])
  })
})

describe('many codes', () => {
  it('never take the time of the products', async () => {
    const { db, rpc } = database()
    let now = 0
    const store = new SampleShopifyStore()
    // Each question takes six seconds of the twenty: the codes stop at half.
    const slow = opened(async (document, variables) => {
      now += 6_000
      return store.ask(document, variables)
    })
    codes.push(
      ...Array.from({ length: 20 }, (_, i) => ({
        id: `m${i}`,
        code: `MORE${i}`
      }))
    )
    try {
      expect(
        await checkStore(db, 't', { now: () => now, open: slow })
      ).toMatchObject({ whole: false })
    } finally {
      codes.splice(3)
    }
    expect(recorded(rpc).codes).toHaveLength(20)
    expect(recorded(rpc).stock?.map((s) => s.id)).toContain('7001')
  })
})

describe('a code the owner just added', () => {
  it('is checked alone, touching no product', async () => {
    const { db, rpc } = database()
    expect(
      await checkCode(db, 't', 'SAVE20', { open: opened() })
    ).toMatchObject({ state: 'active', percent: 15 })
    expect(recorded(rpc).stock).toBeNull()
  })
  it('is simply not known when Shopify is away or not connected', async () => {
    const away = opened(async () => {
      throw new ShopifyError('unavailable')
    })
    expect(await checkCode(database().db, 't', 'X10', { open: away })).toBe(
      'failed'
    )
    // Shopify answered, but not in a way that says anything.
    const odd = opened(async () => ({ c0: { odd: true } }))
    expect(await checkCode(database().db, 't', 'X10', { open: odd })).toBe(
      'failed'
    )
    expect(
      await checkCode(database().db, 't', 'X10', { open: async () => null })
    ).toBe('none')
  })
})

describe('the hourly run', () => {
  it('does nothing while the switch is off', async () => {
    const { db, rpc } = database({ due: [['a']] })
    expect(
      await runShopifyChecks(db, { env: {} as NodeJS.ProcessEnv })
    ).toEqual({ state: 'off', checked: 0, expired: 0, failed: 0 })
    expect(rpc).not.toHaveBeenCalled()
  })
  it('takes three stores at a time until none is due, one failure alone', async () => {
    const { db, rpc } = database({ due: [['a', 'b', 'c'], ['d']] })
    const run = await runShopifyChecks(db, {
      env: sample,
      open: async (_, tenant) => {
        if (tenant === 'b') throw new ShopifyError('unavailable')
        return opened()()
      }
    })
    expect(run).toEqual({ state: 'done', checked: 3, expired: 0, failed: 1 })
    expect(
      rpc.mock.calls.filter((c) => c[0] === 'claim_shopify_checks')
    ).toEqual([
      ['claim_shopify_checks', { want_live: false, lim: 3 }],
      ['claim_shopify_checks', { want_live: false, lim: 3 }]
    ])
  })
  it('starts no store it has no time for', async () => {
    let now = 0
    const { db, rpc } = database({
      due: [
        ['a', 'b', 'c'],
        ['d', 'e', 'f']
      ]
    })
    await runShopifyChecks(db, {
      env: sample,
      now: () => now,
      open: async () => {
        now = 45_000
        return null
      }
    })
    expect(
      rpc.mock.calls.filter((c) => c[0] === 'claim_shopify_checks')
    ).toHaveLength(1)
  })
})
