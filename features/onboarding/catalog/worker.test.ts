// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
import { sampleAsk, type Ask, type AiRun } from '@/features/intelligence/passes'
import {
  klaviyoClient,
  type KlaviyoResponse
} from '@/lib/providers/klaviyo/client'
import { recorded } from '@/lib/providers/klaviyo/recorded'
import {
  recordedCatalogTransport,
  type CatalogStore
} from '@/lib/providers/klaviyo/recorded-catalog'
import { productsDocument } from '@/lib/providers/shopify/documents'
import { ShopifyError } from '@/lib/providers/shopify/errors'
import { SampleShopifyStore } from '@/lib/providers/shopify/sample-store'
import type { CatalogRecord } from './clean'
import { catalogRunMs, readBrandCatalog } from './worker'

type Db = Parameters<typeof readBrandCatalog>[0]
type Job = Parameters<typeof readBrandCatalog>[1]
const job = {
  id: 'job-1',
  tenant_id: 'tenant-1',
  lease_token: 'lease-1',
  kind: 'brand.read_catalog',
  input: { mode: 'fixture' }
} as unknown as Job
const now = Date.parse('2026-11-11T12:00:00Z')

function database() {
  const calls: { name: string; args: Record<string, unknown> }[] = []
  const chain = {
    select: () => chain,
    eq: () => chain,
    single: async () => ({ data: { brand_name: 'Cedar Goods' }, error: null })
  }
  return {
    calls,
    db: {
      from: () => chain,
      rpc: vi.fn(async (name: string, args: Record<string, unknown>) => {
        calls.push({ name, args })
        return { data: {}, error: null }
      })
    } as unknown as Db
  }
}
type Recorded = {
  products: CatalogRecord[]
  findings: {
    topic: string
    value: unknown
    pass: string
    evidence: unknown
    model: string | null
    statement: string
  }[]
  summary: Record<string, unknown>
  live: boolean
}
const recordedOf = (calls: ReturnType<typeof database>['calls']) =>
  calls.find((c) => c.name === 'record_catalog_reading')!
    .args as unknown as Recorded

const read = async (
  options: {
    store?: CatalogStore
    fail?: NonNullable<Parameters<typeof recordedCatalogTransport>[0]>['fail']
    live?: boolean
    ask?: Ask | null
    clock?: () => number
    returns?: boolean
    /** Requests to these addresses never answer (a timeout). */
    hang?: RegExp
    /** The brand's connected Shopify store. */
    shopify?: Parameters<typeof readBrandCatalog>[2]['store']
  } = {}
) => {
  const transport = recordedCatalogTransport({
    store: options.store ?? 'shopify',
    now: new Date(now),
    fail: options.fail,
    returns: options.returns
  })
  const { db, calls } = database()
  const run = await readBrandCatalog(db, job, {
    client: klaviyoClient('pk_SAMPLE0123456789abcdefghij', {
      transport: async (request) => {
        if (options.hang?.test(decodeURIComponent(request.url)))
          throw new DOMException('The operation timed out.', 'TimeoutError')
        return transport(request)
      },
      maxWaits: 0
    }),
    live: options.live ?? false,
    store: options.shopify,
    ask: options.ask === undefined ? sampleAsk : options.ask,
    callMs: 10_000,
    now: options.clock ?? (() => now)
  })
  return { run, calls, transport, stored: recordedOf(calls) }
}
const gemini =
  (content: unknown): Ask =>
  async () =>
    ({
      ok: true,
      content,
      provider: 'gemini',
      model: 'gemini-2.5-flash'
    }) as AiRun

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

describe('readBrandCatalog', () => {
  it("builds a Shopify store's catalog from its events, cleans it and stores it at once", async () => {
    const { run, stored, transport } = await read()
    expect(stored.summary).toEqual({
      state: 'ready',
      source: 'events',
      currency: 'USD',
      currencyCheck: 'matched',
      complete: true,
      // What was read: 90 days, 5 orders and both pages of views.
      window: {
        since: '2026-08-13T12:00:00.000Z',
        orders: 5,
        views: 11,
        oldestOrder: expect.any(String),
        oldestView: expect.any(String)
      }
    })
    expect(stored.live).toBe(false)
    const byId = new Map(stored.products.map((p) => [p.externalId, p]))
    expect(byId.get('7001')).toMatchObject({
      title: 'Field Overshirt',
      priceMinor: 6900,
      compareAtIsSale: true,
      featurable: true,
      bestsellerRank: 1
    })
    // The sample rules found the tote listed twice; the copy is hidden.
    expect(byId.get('7006')).toMatchObject({
      featurable: false,
      hiddenReason: 'duplicate'
    })
    expect(byId.get('7004')).toMatchObject({ hiddenReason: 'no_image' })
    expect(run).toMatchObject({
      state: 'ready',
      source: 'events',
      products: 6,
      featurable: 4,
      analysis: 'done'
    })
    // Klaviyo was only read: the account, the catalog, the metrics, the orders, the views.
    expect(transport.calls.map((c) => c.split('?')[0])).toEqual([
      'GET /api/accounts',
      'GET /api/catalog-items',
      'GET /api/metrics',
      'GET /api/events',
      'GET /api/events/',
      'GET /api/events'
    ])
    // The views first (both pages, through Klaviyo's next link), then the orders.
    expect(transport.calls[3]).toContain('metric_id,"VwdPrd"')
    expect(transport.calls[4]).toContain('page[cursor]=views2')
    expect(transport.calls[5]).toContain('metric_id,"PlcdOr"')
    expect(transport.calls.every((c) => c.startsWith('GET '))).toBe(true)
  })

  it('writes what the catalog says for the Brand strategist, each citing Klaviyo', async () => {
    const { stored } = await read()
    expect(stored.findings).toEqual([
      expect.objectContaining({
        topic: 'price_band',
        statement: 'Most products cost between $18.50 and $120.00.',
        value: { min: 18.5, max: 120, currency: 'USD' },
        evidence: { ref: 'klaviyo:events' },
        pass: 'sample'
      }),
      expect.objectContaining({
        topic: 'locale',
        value: { language: 'en', currency: 'USD' },
        evidence: { ref: 'klaviyo:account' },
        statement: 'The store sells in USD, in English.'
      }),
      expect.objectContaining({
        topic: 'offering',
        statement:
          'Sells products such as Field Overshirt, Canvas Tote and Weekend Knit.',
        pass: 'sample',
        model: null
      })
    ])
  })

  it('reads a catalog sent to Klaviyo directly, with its variants and sales by its own ids', async () => {
    const { stored, transport } = await read({ store: 'custom' })
    // One catalog record could not be read: the read is not whole, so it
    // retires nothing.
    expect(stored.summary).toMatchObject({ source: 'api', complete: false })
    expect(
      stored.products.map((p) => [
        p.externalId,
        p.units90d,
        p.stock,
        p.hiddenReason
      ])
    ).toEqual([
      ['CG-OVERSHIRT', 2, 11, null],
      ['CG-TOTE', 1, null, null],
      ['CG-SCARF', 0, null, 'unpublished']
    ])
    // The catalog was readable: no views were needed.
    expect(transport.calls.filter((c) => c.includes('VwdPrd'))).toEqual([])
    expect(stored.findings[0]).toMatchObject({
      evidence: { ref: 'klaviyo:catalog' }
    })
  })

  describe('cancelled and refunded orders (ONB-ORD)', () => {
    const sold = (products: CatalogRecord[]) =>
      Object.fromEntries(
        products.map((p) => [
          p.externalId,
          [p.units30d, p.units90d, p.bestsellerRank]
        ])
      )

    it('leaves them out of the best sellers', async () => {
      const { stored, transport } = await read({ returns: true })
      expect(sold(stored.products)).toMatchObject({
        // Two of its five were cancelled.
        '7001': [1, 3, 1],
        '7005': [1, 1, 2],
        '7002': [0, 2, 3],
        // Both totes refunded: the tote was second; now its copy, which
        // sold one, is the one kept.
        '7003': [0, 0, null],
        '7006': [0, 1, 4]
      })
      // A cancel of an order placed before the 90 days changes nothing.
      expect(stored.summary).toMatchObject({
        complete: true,
        window: {
          orders: 5,
          returns: 'whole',
          cancelled: 1,
          refunded: 1,
          unmatched: 1
        }
      })
      // Read once each, after the orders.
      expect(
        transport.calls.slice(-3).map((c) => /"(\w+)"/.exec(c)?.[1])
      ).toEqual(['PlcdOr', 'CnclOr', 'RfndOr'])
    })

    it('takes only the units a partial refund lists', async () => {
      const { stored } = await read({ store: 'custom', returns: true })
      expect(sold(stored.products)).toMatchObject({
        'CG-OVERSHIRT': [1, 1, 2],
        'CG-TOTE': [1, 1, 1]
      })
      expect(stored.summary.window).toMatchObject({
        cancelled: 0,
        refunded: 1
      })
    })

    it('reads none and counts every order for a store without the metrics', async () => {
      const { stored, transport } = await read()
      expect(sold(stored.products)['7001']).toEqual([3, 5, 1])
      expect(stored.summary.window).not.toHaveProperty('cancelled')
      expect(transport.calls.some((c) => /CnclOr|RfndOr/.test(c))).toBe(false)
    })

    const failure = (status: number): KlaviyoResponse => ({
      status,
      headers: {},
      body: '{"errors":[]}'
    })
    for (const [name, options] of [
      ['an outage', { fail: { on: 'returns', with: failure(503) } }],
      ['a timeout', { hang: /CnclOr|RfndOr/ }],
      ['a 403', { fail: { on: 'returns', with: failure(403) } }],
      ['a refusal', { fail: { on: 'returns', with: failure(400) } }]
    ] as const)
      it(`counts every order, still retiring what it no longer sees, after ${name} on the cancels and refunds`, async () => {
        const { stored } = await read({ returns: true, ...options })
        expect(sold(stored.products)['7001']).toEqual([3, 5, 1])
        expect(stored.summary).toMatchObject({
          complete: true,
          window: { returns: 'unread', cancelled: 0, refunded: 0 }
        })
      })

    it('still stops for a refused key or the pace on those reads', async () => {
      for (const response of [recorded.badKey, recorded.throttled(30)]) {
        const transport = recordedCatalogTransport({
          now: new Date(now),
          returns: true,
          fail: { on: 'returns', with: response }
        })
        const { db } = database()
        await expect(
          readBrandCatalog(db, job, {
            client: klaviyoClient('pk_SAMPLE0123456789abcdefghij', {
              transport,
              maxWaits: 0
            }),
            live: false,
            ask: sampleAsk,
            callMs: 10_000,
            now: () => now
          })
        ).rejects.toMatchObject({
          kind: response === recorded.badKey ? 'bad_key' : 'rate_limited'
        })
      }
    })
  })

  it('marks a store with no products as having none, and logs it (D16)', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { stored, run } = await read({ store: 'empty' })
    expect(stored).toMatchObject({
      products: [],
      findings: [],
      summary: { state: 'empty', currency: 'USD', reason: 'no_products' }
    })
    expect(stored.summary).not.toHaveProperty('source')
    expect(run).toMatchObject({ state: 'empty', analysis: 'skipped' })
    expect(warn.mock.calls.flat().join(' ')).toContain('no products')
  })

  it('uses the events when the key cannot read the catalog, never stopping the connection for it', async () => {
    const { stored } = await read({
      store: 'custom',
      fail: { on: 'catalog', with: recorded.noScope }
    })
    expect(stored.summary).toMatchObject({ source: 'events', complete: false })
  })

  it('stops, storing nothing, when products were found but none could be stored', async () => {
    const noPages: KlaviyoResponse = {
      status: 200,
      headers: {},
      body: JSON.stringify({
        data: [
          {
            type: 'event',
            attributes: {
              datetime: '2026-11-10T10:00:00+00:00',
              event_properties: {
                Name: 'Field Overshirt',
                ProductID: 1,
                Price: '$89.00'
              }
            }
          }
        ],
        links: { next: null }
      })
    }
    const transport = recordedCatalogTransport({
      now: new Date(now),
      fail: { on: 'views', with: noPages }
    })
    const { db, calls } = database()
    await expect(
      readBrandCatalog(db, job, {
        client: klaviyoClient('pk_SAMPLE0123456789abcdefghij', {
          transport,
          maxWaits: 0
        }),
        live: false,
        ask: sampleAsk,
        callMs: 10_000,
        now: () => now
      })
    ).rejects.toMatchObject({ code: 'no_storable_product' })
    expect(calls.map((c) => c.name)).not.toContain('record_catalog_reading')
  })

  it('features nothing and states no locale when the orders are in another currency', async () => {
    const eur: KlaviyoResponse = {
      ...recorded.account,
      body: recorded.account.body.replace('"USD"', '"EUR"')
    }
    const { stored } = await read({ fail: { on: 'account', with: eur } })
    expect(stored.summary).toMatchObject({
      currency: 'EUR',
      currencyCheck: 'mismatch',
      reason: 'currency_mismatch'
    })
    expect(stored.products.some((p) => p.featurable)).toBe(false)
    // No price band in a currency the prices may not be in, and no locale.
    expect(stored.findings.map((f) => f.topic)).toEqual(['offering'])
  })

  it('uses the events when Klaviyo refuses the catalog request (a changed address), and says the read is not whole', async () => {
    const { stored } = await read({
      store: 'custom',
      fail: {
        on: 'catalog',
        with: {
          status: 400,
          headers: {},
          body: '{"errors":[{"code":"invalid"}]}'
        }
      }
    })
    expect(stored.summary).toMatchObject({ source: 'events', complete: false })
  })

  it('stops for Klaviyo to pause the job on a refused key, a missing scope or a rate limit, storing nothing', async () => {
    for (const [response, kind] of [
      [recorded.badKey, 'bad_key'],
      [recorded.noScope, 'missing_scope'],
      [recorded.throttled(30), 'rate_limited']
    ] as const) {
      const transport = recordedCatalogTransport({
        now: new Date(now),
        fail: { on: 'orders', with: response }
      })
      const { db, calls } = database()
      await expect(
        readBrandCatalog(db, job, {
          client: klaviyoClient('pk_SAMPLE0123456789abcdefghij', {
            transport,
            maxWaits: 0
          }),
          live: false,
          ask: sampleAsk,
          callMs: 10_000,
          now: () => now
        })
      ).rejects.toMatchObject({ kind })
      expect(calls.map((c) => c.name)).not.toContain('record_catalog_reading')
    }
  })

  const slowAfter = (part: string, left: number) => {
    const state = { clock: now }
    const answers = recordedCatalogTransport({ now: new Date(now) })
    const slow = (async (request) => {
      const answer = await answers(request)
      if (decodeURIComponent(request.url).includes(part))
        state.clock = now + catalogRunMs - left
      return answer
    }) as typeof answers
    return { state, answers, slow }
  }

  it('never calls a store with nothing read yet "no products": it tries again later, replacing nothing', async () => {
    // The catalog answer takes most of the run's time.
    const { state, answers, slow } = slowAfter('/api/catalog-items', 12_000)
    const { db, calls } = database()
    await expect(
      readBrandCatalog(db, job, {
        client: klaviyoClient('pk_SAMPLE0123456789abcdefghij', {
          transport: slow,
          maxWaits: 0
        }),
        live: false,
        ask: sampleAsk,
        callMs: 10_000,
        now: () => state.clock
      })
    ).rejects.toMatchObject({ kind: 'unavailable' })
    expect(calls.map((c) => c.name)).not.toContain('record_catalog_reading')
    // No Klaviyo page without the time for it and the analyst's call.
    expect(answers.calls.map((c) => c.split('?')[0])).toEqual([
      'GET /api/accounts',
      'GET /api/catalog-items'
    ])
  })

  it('reads the views before the orders, and stores what it read in time as an incomplete read', async () => {
    const { state, answers, slow } = slowAfter('metric_id,"VwdPrd"', 12_000)
    const { db, calls } = database()
    const done = await readBrandCatalog(db, job, {
      client: klaviyoClient('pk_SAMPLE0123456789abcdefghij', {
        transport: slow,
        maxWaits: 0
      }),
      live: false,
      ask: sampleAsk,
      callMs: 10_000,
      now: () => state.clock
    })
    expect(done).toMatchObject({ state: 'ready', complete: false })
    expect(recordedOf(calls).summary).toMatchObject({
      complete: false,
      window: { orders: 0, views: 6 }
    })
    expect(answers.calls.map((c) => c.split('?')[0])).toEqual([
      'GET /api/accounts',
      'GET /api/catalog-items',
      'GET /api/metrics',
      'GET /api/events'
    ])
  })

  it('for a live store with no model set up, stores the counted facts as code and no words', async () => {
    const { stored, run } = await read({ live: true, ask: null })
    expect(run.analysis).toBe('skipped')
    expect(stored.findings.map((f) => [f.topic, f.pass])).toEqual([
      ['price_band', 'code'],
      ['locale', 'code']
    ])
    // Without the analyst, the copy of the tote is not known to be one.
    expect(
      stored.products.find((p) => p.externalId === '7006')!.hiddenReason
    ).toBeNull()
  })

  it("takes a live model's checked answer: alike duplicates only, and a sentence without numbers or claims", async () => {
    const { stored } = await read({
      live: true,
      ask: gemini({
        duplicates: [
          { keep: '7006', drop: '7003' },
          { keep: '7001', drop: '7002' }
        ],
        offering: {
          statement: 'Sells menswear basics: overshirts, knitwear and bags.',
          confidence: 0.97
        }
      })
    })
    const hidden = stored.products
      .filter((p) => p.hiddenReason === 'duplicate')
      .map((p) => p.externalId)
    // The tote that sold more is kept; an overshirt is never a knit.
    expect(hidden).toEqual(['7006'])
    expect(stored.findings.find((f) => f.topic === 'offering')).toMatchObject({
      statement: 'Sells menswear basics: overshirts, knitwear and bags.',
      pass: 'model',
      model: 'gemini-2.5-flash'
    })
    const bragging = await read({
      live: true,
      ask: gemini({
        duplicates: [],
        offering: {
          statement: 'The best menswear, 50% off today.',
          confidence: 0.9
        }
      })
    })
    expect(bragging.stored.findings.map((f) => f.topic)).not.toContain(
      'offering'
    )
  })

  it('stores the catalog without the analysis when the model fails', async () => {
    for (const ask of [
      (async () => ({ ok: false, code: 'unavailable' })) as Ask,
      (async () => {
        throw new Error('network')
      }) as Ask,
      gemini({ nonsense: true })
    ]) {
      const { stored, run } = await read({ live: true, ask })
      expect(run).toMatchObject({ state: 'ready', analysis: 'skipped' })
      expect(stored.findings.map((f) => f.topic)).toEqual([
        'price_band',
        'locale'
      ])
    }
  })

  describe('with the brand’s Shopify store connected (SHOPIFY-ACCESS)', () => {
    const failed = vi.fn(async (error: ShopifyError) =>
      error.kind === 'rejected' ? ('expired' as const) : ('failed' as const)
    )
    const store = (
      over: Partial<
        NonNullable<Parameters<typeof readBrandCatalog>[2]['store']>
      > = {}
    ) => ({
      ask: new SampleShopifyStore('cedar.example'),
      currency: 'USD',
      revision: 7,
      failed,
      keepStore: true,
      ...over
    })
    const refusing = (kind: 'rejected' | 'unavailable') => ({
      ask: async () => {
        throw new ShopifyError(kind)
      }
    })

    it('takes the products and what is left from the store, the sales from Klaviyo', async () => {
      const { stored, transport } = await read({ shopify: store() })
      expect(stored.summary).toMatchObject({
        state: 'ready',
        source: 'shopify',
        currency: 'USD',
        currencyCheck: 'matched',
        complete: true,
        // Saved only while this is still the connection.
        storeRevision: 7
      })
      const byId = new Map(stored.products.map((p) => [p.externalId, p]))
      expect([...byId.keys()].sort()).toEqual([
        '7001',
        '7002',
        '7003',
        '7004',
        '7005'
      ])
      expect(byId.get('7001')).toMatchObject({
        title: 'Field Overshirt',
        priceMinor: 8900,
        stock: 24,
        bestsellerRank: 1
      })
      expect(byId.get('7003')!.stock).toBe(0)
      // A pre-order and an uncounted product are not sold out.
      expect(byId.get('7004')!.stock).toBeNull()
      expect(byId.get('7005')!.stock).toBeNull()
      expect(stored.findings[0]!.evidence).toEqual({ ref: 'shopify:products' })
      // Klaviyo's own copy of the catalog is not read.
      expect(transport.calls.some((c) => c.includes('catalog-items'))).toBe(
        false
      )
      expect(transport.calls.some((c) => c.includes('events'))).toBe(true)
      expect((await read()).stored.summary).not.toHaveProperty('storeRevision')
    })

    it('reads the orders before the views, even after a slow store', async () => {
      // The store takes its whole half of the time.
      let clock = now
      const sample = new SampleShopifyStore('cedar.example')
      const { stored, transport } = await read({
        clock: () => clock,
        shopify: store({
          ask: {
            ask: async (document, variables) => {
              clock = now + catalogRunMs / 2
              return sample.ask(document, variables)
            }
          }
        })
      })
      expect(transport.calls.filter((c) => /\/events/.test(c))).toHaveLength(1)
      const first = stored.products.find((p) => p.externalId === '7001')!
      expect(first.bestsellerRank).toBe(1)
      expect(first.units90d).toBeGreaterThan(0)
    })

    it('never replaces the saved sales with none because there was no time for the orders', async () => {
      let clock = now
      const sample = new SampleShopifyStore('cedar.example')
      const late = store({
        ask: {
          ask: async (document, variables) => {
            clock = now + catalogRunMs - 1_000
            return sample.ask(document, variables)
          }
        }
      })
      await expect(
        read({ clock: () => clock, shopify: late })
      ).rejects.toMatchObject({ kind: 'unavailable' })
    })

    it('keeps what the events show when the store was not read whole', async () => {
      const whole = new SampleShopifyStore('cedar.example')
      const { stored } = await read({
        shopify: store({
          ask: {
            ask: async (document, variables) => {
              if (variables?.after) throw new ShopifyError('rate_limited')
              const page = (await whole.ask(document, variables)) as {
                products?: { nodes: unknown[] }
              }
              return page.products
                ? {
                    products: {
                      nodes: page.products.nodes.slice(0, 1),
                      pageInfo: { hasNextPage: true, endCursor: 'c1' }
                    }
                  }
                : page
            }
          }
        })
      })
      // Nothing is retired for a read cut short.
      expect(stored.summary).toMatchObject({
        source: 'shopify',
        complete: false
      })
      expect(stored.products.length).toBeGreaterThan(1)
      expect(stored.products.find((p) => p.externalId === '7001')!.stock).toBe(
        24
      )
    })

    it('never replaces the store’s products with less because Shopify is away', async () => {
      await expect(
        read({ shopify: store({ ask: refusing('unavailable') }) })
      ).rejects.toMatchObject({ kind: 'unavailable' })
      // Nothing came from the store before: Klaviyo is read as always.
      expect(
        (
          await read({
            shopify: store({ ask: refusing('unavailable'), keepStore: false })
          })
        ).stored.summary
      ).toMatchObject({ source: 'events' })
    })

    it('waits too when it was cut short before one product on the online store', async () => {
      const unlisted = {
        ask: async (_: string, variables?: Record<string, unknown>) => {
          if (variables?.after) throw new ShopifyError('rate_limited')
          const page = (await new SampleShopifyStore().ask(
            productsDocument
          )) as { products: { nodes: object[] } }
          return {
            products: {
              nodes: [{ ...page.products.nodes[0], onlineStoreUrl: null }],
              pageInfo: { hasNextPage: true, endCursor: 'c1' }
            }
          }
        }
      }
      await expect(
        read({ shopify: store({ ask: unlisted }) })
      ).rejects.toMatchObject({ kind: 'unavailable' })
      expect(
        (await read({ shopify: store({ ask: unlisted, keepStore: false }) }))
          .stored.summary
      ).toMatchObject({ source: 'events' })
    })

    it('goes back to Klaviyo when Shopify refuses the key', async () => {
      const { stored } = await read({
        shopify: store({ ask: refusing('rejected') })
      })
      expect(stored.summary).toMatchObject({ source: 'events' })
      expect(failed).toHaveBeenLastCalledWith(
        expect.objectContaining({ kind: 'rejected' })
      )
    })

    it('reads Klaviyo when the store sells nothing online itself', async () => {
      const { stored } = await read({
        shopify: store({
          ask: {
            ask: async () => ({
              products: { nodes: [], pageInfo: { hasNextPage: false } }
            })
          }
        })
      })
      expect(stored.summary).toMatchObject({ source: 'events' })
    })
  })

  it('fails the job when the catalog cannot be stored', async () => {
    const { db } = database()
    ;(db.rpc as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
      data: null,
      error: { code: 'PT409', message: 'Lease unavailable' }
    })
    await expect(
      readBrandCatalog(db, job, {
        client: klaviyoClient('pk_SAMPLE0123456789abcdefghij', {
          transport: recordedCatalogTransport({ now: new Date(now) }),
          maxWaits: 0
        }),
        live: false,
        ask: sampleAsk,
        callMs: 10_000,
        now: () => now
      })
    ).rejects.toMatchObject({ code: 'PT409' })
  })
})
