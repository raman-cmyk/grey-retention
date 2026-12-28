// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
import { ShopifyError } from '@/lib/providers/shopify/errors'
import { SampleShopifyStore } from '@/lib/providers/shopify/sample-store'
import { askStore } from './chat'

const rpc = vi.fn(async () => ({ data: null, error: null }))
const db = { rpc } as never
const open =
  (live = true, ask?: () => Promise<unknown>) =>
  async () => ({
    store: ask ? { ask } : new SampleShopifyStore(),
    domain: 'cedar-lane.myshopify.com',
    live,
    currency: 'USD',
    revision: 2
  })
beforeEach(() => {
  vi.stubEnv('SHOPIFY_MODE', 'live')
  rpc.mockClear()
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe('GROS asking the store', () => {
  it('finds a product with how many are left', async () => {
    expect(
      await askStore(db, 't', { what: 'products', words: 'overshirt' }, open())
    ).toMatchObject({
      products: [{ title: 'Field Overshirt', stock: 24, price: 89 }]
    })
  })
  it('says what one code does, and lists the working ones', async () => {
    expect(
      await askStore(db, 't', { what: 'codes', words: 'SAVE20' }, open())
    ).toMatchObject({ code: 'SAVE20', state: 'active', percent: 15 })
    expect(
      await askStore(db, 't', { what: 'codes', words: 'NOPE' }, open())
    ).toMatchObject({ code: 'NOPE', state: 'missing' })
    const list = (await askStore(
      db,
      't',
      { what: 'codes', words: null },
      open()
    )) as { codes: { code: string }[]; note: string }
    expect(list.codes.map((c) => c.code)).toContain('WELCOME10')
    expect(list.note).toContain('only the approved codes')
    expect(JSON.stringify(list).length).toBeLessThan(10_000)
  })
  it('marks the sample store as one', async () => {
    expect(
      await askStore(db, 't', { what: 'codes', words: null }, open(false))
    ).toMatchObject({ sample: true })
  })
  it('asks only for products or codes', async () => {
    const opened = vi.fn(open())
    for (const ask of [
      { what: null, words: null },
      { what: 'orders', words: 'all' },
      { what: 'products', words: ' ' }
    ])
      expect(await askStore(db, 't', ask, opened)).toHaveProperty('error')
    expect(opened).not.toHaveBeenCalled()
  })
  it('never lets a store it could not read look empty', async () => {
    const failing = (kind: 'rejected' | 'unavailable' | 'missing_access') =>
      askStore(
        db,
        't',
        { what: 'codes', words: null },
        open(true, async () => {
          throw new ShopifyError(kind)
        })
      )
    expect(await failing('unavailable')).toEqual({
      error: expect.stringContaining('Do not treat this as zero stock')
    })
    expect(rpc).not.toHaveBeenCalled()
    // Not enough to end the connection: the hourly check decides that.
    expect(await failing('missing_access')).toEqual({
      error: expect.stringContaining('read_discounts')
    })
    expect(rpc).not.toHaveBeenCalled()
    expect(await failing('rejected')).toEqual({
      error: expect.stringContaining('connects it again')
    })
    expect(rpc).toHaveBeenCalledWith('expire_shopify_connection', {
      t: 't',
      expected: 2
    })
  })
  it('sends the owner to Settings when no store is connected', async () => {
    expect(
      await askStore(db, 't', { what: 'codes', words: null }, async () => null)
    ).toEqual({ error: expect.stringContaining('Settings → Connections') })
    // Never to a card that is not there.
    vi.stubEnv('SHOPIFY_MODE', '')
    const { error } = (await askStore(
      db,
      't',
      { what: 'codes', words: null },
      async () => null
    )) as { error: string }
    expect(error).not.toContain('Settings')
  })
  it('fits one answer of the chat, and says when there is more', async () => {
    const code = (n: number) => ({
      discount: {
        __typename: 'DiscountCodeBasic',
        title: `CODE${n}`,
        status: 'ACTIVE',
        startsAt: '2026-01-01T00:00:00Z',
        endsAt: null,
        summary: '10% off one-time purchase products '.repeat(8),
        customerGets: { value: { percentage: 0.1 } },
        codes: { nodes: [{ code: `CODE${n}` }] }
      }
    })
    const variant = {
      title: 'A long variant name / in one colour / and one size'.repeat(2),
      price: '10.00',
      availableForSale: true,
      inventoryQuantity: 3
    }
    const product = {
      title: 'A long product title '.repeat(9),
      status: 'ACTIVE',
      onlineStoreUrl: `https://www.cedar-lane.example/products/${'x'.repeat(200)}`,
      totalInventory: 3,
      tracksInventory: true,
      priceRangeV2: {
        minVariantPrice: { amount: '10.00', currencyCode: 'USD' },
        maxVariantPrice: { amount: '10.00' }
      },
      compareAtPriceRange: null,
      variants: { nodes: Array(10).fill(variant) }
    }
    const pageInfo = { hasNextPage: false }
    const large = open(true, async () => ({
      discountNodes: {
        nodes: Array.from({ length: 50 }, (_, n) => code(n)),
        pageInfo
      },
      products: { nodes: Array(10).fill(product), pageInfo }
    }))
    for (const ask of [
      { what: 'codes', words: null },
      { what: 'products', words: 'long' }
    ]) {
      const answer = (await askStore(db, 't', ask, large)) as {
        more: boolean
        codes?: { code: string }[]
        products?: unknown[]
      }
      expect(JSON.stringify(answer).length).toBeLessThan(10_000)
      expect(answer.more).toBe(true)
      const items = answer.codes ?? answer.products!
      expect(items.length).toBeGreaterThan(3)
      // The first ones, in the store's order.
      if (answer.codes) expect(answer.codes[0]!.code).toBe('CODE0')
    }
  })
})
