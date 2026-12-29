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
      done(table === 'sold_out_promotions' ? choices : { data: rows, error })
    return chain
  }
  return { ops, db: { from } as unknown as Db }
}

/** A database that also answers which products the owner pushed first. */
function withPushes(rows: unknown[], pushed: string[] | 'error') {
  const table = (answer: () => unknown) => {
    const chain: Record<string, unknown> = {}
    for (const op of ['eq', 'is', 'in', 'or', 'not', 'order', 'limit'])
      chain[op] = () => chain
    chain.then = (done: (v: unknown) => unknown) => done(answer())
    return chain
  }
  return {
    from: () => ({
      select: (columns: string) =>
        columns === 'id,owner_first_at'
          ? table(() =>
              pushed === 'error'
                ? { data: null, error: { message: 'down' } }
                : {
                    data: pushed.map((id) => ({
                      id,
                      owner_first_at: '2026-12-28T10:00:00Z'
                    })),
                    error: null
                  }
            )
          : table(() => ({ data: rows, error: null }))
    })
  } as unknown as Db
}

describe('listCatalog', () => {
  it('leads with what the owner pushed first, and moves the best sellers down (UI-BRAND-9)', async () => {
    const rows = [
      row(),
      row({ id: 'p2', title: 'Weekend Knit', bestseller_rank: 2 }),
      row({ id: 'p3', title: 'Quiet Tote', bestseller_rank: null }),
      row({
        id: 'p4',
        title: 'Hidden Cap',
        bestseller_rank: null,
        featurable: false,
        hidden_reason: 'owner_hidden'
      })
    ]
    // p4 was pushed once but is hidden now: a hidden product never leads.
    const entries = await listCatalog(withPushes(rows, ['p3', 'p4']), 't')
    expect(
      entries.map((e) => [e.id, e.bestsellerRank, e.pushedFirst ?? false])
    ).toEqual([
      ['p3', 1, true],
      ['p1', 2, false],
      ['p2', 3, false],
      ['p4', null, false]
    ])
    // The order could not be read: the products still come, by their sales.
    expect(
      (await listCatalog(withPushes(rows, 'error'), 't')).map((e) => [
        e.id,
        e.bestsellerRank
      ])
    ).toEqual([
      ['p1', 1],
      ['p2', 2],
      ['p3', null],
      ['p4', null]
    ])
  })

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
      // the products, the kept add-ons, the owner's pushes, sold out ones he promotes
    ).toHaveLength(4)
    expect(
      (await listCatalog(database(stored).db, 't', { keep: [] })).map(
        (e) => e.id
      )
    ).toEqual(['p1'])
  })

  it('takes a sold out product the owner still promotes as one whose stock is unknown', async () => {
    const rows = [row({ stock: 0, stock_known: true })]
    const stock = async (chosen: boolean, error: unknown = null) =>
      (
        await listCatalog(
          database(rows, null, {
            data: chosen ? [{ product_id: 'p1' }] : [],
            error
          }).db,
          't'
        )
      )[0]!.stock
    expect(await stock(false)).toBe(0)
    expect(await stock(true)).toBeNull()
    // Not readable: it waits for stock, and the list still comes.
    expect(await stock(true, { code: '42501' })).toBe(0)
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
