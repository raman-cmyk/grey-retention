// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { assemblyProducts, listCatalog } from './read'

type Db = Parameters<typeof listCatalog>[0]
const row = (over: Record<string, unknown> = {}) => ({
  id: 'p1',
  external_id: '7001',
  title: 'Field Overshirt',
  url: 'https://cedar.example/products/field-overshirt',
  price_minor: 6900,
  currency: 'USD',
  compare_at_minor: 8900,
  compare_at_is_sale: true,
  image_url: 'https://cedar.example/i.jpg',
  featurable: true,
  hidden_reason: null,
  units_30d: 3,
  units_90d: 5,
  bestseller_rank: 1,
  launched_at: null,
  new_arrival: false,
  stock: 0,
  stock_known: false,
  ...over
})

function database(
  rows: unknown[],
  error: unknown = null,
  choices: { data: unknown[]; error: unknown } = { data: [], error: null }
) {
  const ops: [string, unknown[]][] = []
  const from = (table: string) => {
    const chain: Record<string, unknown> = {}
    for (const op of ['select', 'eq', 'is', 'in', 'or', 'order', 'limit'])
      chain[op] = (...args: unknown[]) => {
        ops.push([op, args])
        return chain
      }
    chain.then = (done: (v: unknown) => unknown) =>
      done(table === 'brand_product_choices' ? choices : { data: rows, error })
    return chain
  }
  return { ops, db: { from } as unknown as Db }
}

describe('listCatalog', () => {
  it("gives the workspace's current Klaviyo products, best sellers first, in the store's money", async () => {
    const { db, ops } = database([
      row(),
      row({
        id: 'p2',
        external_id: '7002',
        title: 'Weekend Knit',
        price_minor: 12000,
        compare_at_minor: 24000,
        compare_at_is_sale: false,
        bestseller_rank: null,
        stock: 4,
        stock_known: true,
        featurable: false,
        hidden_reason: 'not_picked'
      })
    ])
    const entries = await listCatalog(db, 'tenant-1')
    expect(entries[0]).toEqual({
      id: 'p1',
      externalId: '7001',
      title: 'Field Overshirt',
      url: 'https://cedar.example/products/field-overshirt',
      price: '$69.00',
      amount: 69,
      currency: 'USD',
      compareAt: '$89.00',
      image: 'https://cedar.example/i.jpg',
      featurable: true,
      hiddenReason: null,
      unitsSold30d: 3,
      unitsSold90d: 5,
      bestsellerRank: 1,
      launchedAt: null,
      newArrival: false,
      // The store does not say: unknown, not out of stock.
      stock: null
    })
    // A permanent compare-at price is never shown.
    expect(entries[1]).toMatchObject({
      compareAt: null,
      stock: 4,
      hiddenReason: 'not_picked'
    })
    expect(ops).toContainEqual(['eq', ['tenant_id', 'tenant-1']])
    expect(ops).toContainEqual(['eq', ['source', 'klaviyo']])
    expect(ops).toContainEqual(['is', ['retired_at', null]])
    expect(ops).not.toContainEqual(['eq', ['featurable', true]])
    const only = database([])
    await listCatalog(only.db, 'tenant-1', { featurableOnly: true })
    expect(only.ops).toContainEqual(['eq', ['featurable', true]])
    expect(only.ops).not.toContainEqual(['eq', ['synthetic', false]])
    // ONB-057b: a live store never shows the fake Klaviyo's products.
    const real = database([])
    await listCatalog(real.db, 'tenant-1', { synthetic: false })
    expect(real.ops).toContainEqual(['eq', ['synthetic', false]])
  })

  it('keeps an add-on only for an email that already features it (ONB-202)', async () => {
    const id = '00000000-0000-4000-8000-0000000000aa'
    const stored = [
      row(),
      row({
        id,
        title: 'Gift Card',
        featurable: false,
        hidden_reason: 'not_picked'
      })
    ]
    const kept = database(stored)
    const entries = await listCatalog(kept.db, 't', { keep: [id, 'p-sample'] })
    expect(entries.map((e) => [e.id, e.featurable])).toEqual([
      ['p1', true],
      [id, true]
    ])
    // Only a real product id is asked for, always within the workspace.
    expect(kept.ops).toContainEqual(['in', ['id', [id]]])
    expect(
      kept.ops.filter(([op, args]) => op === 'eq' && args[0] === 'tenant_id')
    ).toHaveLength(3)
    expect(
      (await listCatalog(database(stored).db, 't', { keep: [] })).map(
        (e) => e.id
      )
    ).toEqual(['p1'])
  })

  it('never features a product the owner ruled out, except in an email that has it (ONB-NEW-001)', async () => {
    const no = {
      data: [{ product_id: 'p1', choice: 'never' }],
      error: null
    }
    const rows = [row(), row({ id: 'p2', external_id: '7002' })]
    const db = () => database(rows, null, no).db
    expect(
      (await listCatalog(db(), 't')).map((e) => [e.featurable, e.hiddenReason])
    ).toEqual([
      [false, 'owner'],
      [true, null]
    ])
    expect(
      (await listCatalog(db(), 't', { featurableOnly: true })).map((e) => e.id)
    ).toEqual(['p2'])
    expect((await listCatalog(db(), 't', { keep: ['p1'] }))[0]).toMatchObject({
      id: 'p1',
      featurable: true
    })
    // Choices that cannot be read: no list, never the product by accident.
    await expect(
      listCatalog(
        database(rows, null, { data: [], error: { code: '42501' } }).db,
        't'
      )
    ).rejects.toMatchObject({ code: '42501' })
  })

  it('takes a sold out product the owner still promotes as one whose stock is unknown', async () => {
    const rows = [row({ stock: 0, stock_known: true })]
    const stock = async (choice?: string) =>
      (
        await listCatalog(
          database(rows, null, {
            data: choice ? [{ product_id: 'p1', choice }] : [],
            error: null
          }).db,
          't'
        )
      )[0]!.stock
    expect(await stock()).toBe(0)
    expect(await stock('sold_out_ok')).toBeNull()
  })

  it('never lists an add-on, though stored as a featurable bestseller, and still fills the list (ONB-202)', async () => {
    const { db, ops } = database([
      row({ id: 'shield', title: 'Package Protection', bestseller_rank: 1 }),
      row({ id: 'card', title: 'Gift Card', bestseller_rank: 2 }),
      ...Array.from({ length: 510 }, (_, i) =>
        row({ id: `p${i}`, title: `Shirt ${i}`, bestseller_rank: i + 3 })
      )
    ])
    const entries = await listCatalog(db, 't', { featurableOnly: true })
    expect(entries).toHaveLength(500)
    expect(entries[0]!.id).toBe('p0')
    // More rows are asked for than are given.
    const limit = ops.find(([op]) => op === 'limit')![1][0] as number
    expect(limit).toBeGreaterThan(500)
    expect(limit).toBeLessThanOrEqual(1000)
  })

  it('formats money without minor units in such a currency, and throws a read error', async () => {
    const yen = await listCatalog(
      database([
        row({ currency: 'JPY', price_minor: 6900, compare_at_minor: null })
      ]).db,
      't'
    )
    expect(yen[0]!.price).toBe('¥6,900')
    await expect(
      listCatalog(database([], { code: '42501' }).db, 't')
    ).rejects.toMatchObject({
      code: '42501'
    })
  })
})

describe('assemblyProducts', () => {
  it('hands the assembly only products with a photo, and a compare-at only for a sale', async () => {
    const entries = await listCatalog(
      database([
        row(),
        row({ id: 'p2', image_url: null }),
        row({ id: 'p3', compare_at_is_sale: false })
      ]).db,
      't'
    )
    expect(assemblyProducts(entries)).toEqual([
      {
        id: 'p1',
        title: 'Field Overshirt',
        price: '$69.00',
        compareAt: '$89.00',
        compareAtIsSale: true,
        image: 'https://cedar.example/i.jpg',
        url: 'https://cedar.example/products/field-overshirt',
        featurable: true
      },
      {
        id: 'p3',
        title: 'Field Overshirt',
        price: '$69.00',
        image: 'https://cedar.example/i.jpg',
        url: 'https://cedar.example/products/field-overshirt',
        featurable: true
      }
    ])
  })
})
