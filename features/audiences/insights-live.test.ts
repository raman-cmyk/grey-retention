// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('next/server', () => ({ after: vi.fn() }))
import {
  klaviyoClient,
  type KlaviyoTransport
} from '@/lib/providers/klaviyo/client'
import {
  readCustomerData,
  readCustomerInsightsSoon,
  refreshCustomerInsights,
  storedFrom
} from './insights-live'

const key = 'pk_SAMPLE0123456789abcdefghij'
const now = Date.parse('2026-12-07T12:00:00Z')
const json = (body: unknown) => ({
  status: 200,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body)
})
const metric = (id: string, name: string, integration: string) => ({
  type: 'metric',
  id,
  attributes: { name, integration: { name: integration } }
})
const order = (profile: string, days: number, value: number) => ({
  type: 'event',
  id: `${profile}-${days}`,
  attributes: {
    datetime: new Date(now - days * 86_400_000).toISOString(),
    event_properties: { $value: value, Items: ['Socks'], 'Discount Codes': [] }
  },
  relationships: { profile: { data: { type: 'profile', id: profile } } }
})

/** Only the events of the days an address asks for, as Klaviyo answers. */
const asked = (url: string, events: ReturnType<typeof order>[]) => {
  const since = /greater-than\(datetime,([^)]+)\)/.exec(url)?.[1]
  const until = /less-or-equal\(datetime,([^)]+)\)/.exec(url)?.[1]
  return events.filter(({ attributes: { datetime } }) => {
    const at = Date.parse(datetime)
    return at > Date.parse(since ?? '') && (!until || at <= Date.parse(until))
  })
}

/** A Klaviyo account with orders, clicks, segments and lists (GET only). */
const account: KlaviyoTransport = async (request) => {
  if (request.method !== 'GET') throw new Error('not a read')
  const url = decodeURIComponent(request.url)
  if (url.includes('/api/metrics'))
    return json({
      data: [
        metric('PO', 'Placed Order', 'Shopify'),
        metric('CE', 'Clicked Email', 'Klaviyo')
      ],
      links: { next: null }
    })
  if (url.includes('metric_id,"PO"'))
    return json({
      data: asked(url, [
        order('a', 10, 50),
        order('a', 40, 70),
        order('b', 5, 30)
      ]),
      links: { next: null }
    })
  if (url.includes('metric_id,"CE"'))
    return json({
      data: [
        {
          ...order('c', 2, 0),
          attributes: { datetime: new Date(now).toISOString() }
        }
      ],
      links: { next: null }
    })
  if (url.includes('/api/segments'))
    return json({
      data: [{ id: 'S1', attributes: { name: 'VIP', profile_count: 12 } }],
      links: { next: null }
    })
  if (url.includes('/api/lists'))
    return json({
      data: [
        { id: 'L1', attributes: { name: 'Newsletter', profile_count: 300 } }
      ],
      links: { next: null }
    })
  return { status: 404, headers: {}, body: '' }
}

/** A fake service-role client: the connection, the key and the commands. */
function workerDb(claim = true) {
  const rpc = vi.fn(async (name: string) => {
    if (name === 'klaviyo_api_key') return { data: key, error: null }
    if (name === 'claim_customer_insights_read')
      return { data: claim ? 'token-1' : null, error: null }
    return { data: null, error: null }
  })
  const chain = {
    select: () => chain,
    eq: () => chain,
    maybeSingle: async () => ({
      data: { mode: 'live', status: 'connected', account_currency: 'USD' },
      error: null
    })
  }
  return { db: { from: () => chain, rpc } as never, rpc }
}

const liveEnv = { KLAVIYO_MODE: 'live' } as unknown as NodeJS.ProcessEnv

afterEach(() => vi.unstubAllGlobals())

describe('the customer insights read (AUD-INSIGHTS-001)', () => {
  it('reads orders, clicks, segments and lists, and stores only sums', async () => {
    const data = await readCustomerData(
      klaviyoClient(key, { transport: account, maxWaits: 0 }),
      'USD',
      now
    )
    expect(data.orders).toHaveLength(3)
    expect(data.clicks).toHaveLength(1)
    expect(data.refunds).toBeNull()
    expect(data.segments).toEqual([
      { id: 'S1', name: 'VIP', people: 12, active: true, starred: false }
    ])
    const stored = storedFrom(data)
    expect(stored).toMatchObject({
      v: 1,
      headline: { customers: 2, revenue: 150 }
    })
    expect(JSON.stringify(stored)).not.toMatch(/"a"|"b"|"c"/)
  })

  it('keeps the customer numbers when the Flows page numbers cannot be read (FLOW-112)', async () => {
    let metrics = 0
    const data = await readCustomerData(
      klaviyoClient(key, {
        // The second question about the event names is the Flows page's own.
        transport: async (request) =>
          request.url.includes('/api/metrics') && ++metrics > 1
            ? { status: 500, headers: {}, body: '' }
            : account(request),
        maxWaits: 0
      }),
      'USD',
      now
    )
    expect(metrics).toBeGreaterThan(1)
    expect(data.orders).toHaveLength(3)
    expect(data.journey?.left.complete).toBe(false)
    expect(storedFrom(data).people).toMatchObject({
      signedUp: null,
      left: null
    })
    expect(storedFrom(data).people?.first).not.toBeNull()
  })

  it('stops asking Klaviyo once its time is used up, and says what it did not read', async () => {
    let clock = 0
    const asked: string[] = []
    const slow: KlaviyoTransport = async (request) => {
      asked.push(decodeURIComponent(request.url))
      clock += 10_000
      return account(request)
    }
    const data = await readCustomerData(
      klaviyoClient(key, { transport: slow, maxWaits: 0 }),
      'USD',
      now,
      25_000,
      () => clock
    )
    // Segments, lists and metrics took 30 seconds: no event was asked for.
    expect(asked.some((u) => u.includes('/api/events'))).toBe(false)
    expect(data.orders).toEqual([])
    expect(data.ordersComplete).toBe(false)
    expect(data.clicks).toBeNull()
    expect(data.segments).toHaveLength(1)
  })

  it('still reads the clicks after slow events for the Flows page', async () => {
    let clock = 0
    const slow: KlaviyoTransport = async (request) => {
      const url = decodeURIComponent(request.url)
      if (url.includes('/api/metrics')) {
        const names = await account(request)
        const body = JSON.parse(names.body) as { data: unknown[] }
        body.data.push(metric('JO', 'Subscribed to List', 'Klaviyo'))
        return json(body)
      }
      if (!url.includes('metric_id,"JO"')) return account(request)
      clock += 10_000
      return json({ data: [], links: { next: request.url } })
    }
    const data = await readCustomerData(
      klaviyoClient(key, { transport: slow, maxWaits: 0 }),
      'USD',
      now,
      60_000,
      () => clock
    )
    expect(data.journey?.signedUp.complete).toBe(false)
    expect(data.clicks).toHaveLength(1)
  })

  it('stores the segments alone when the store has no orders', () => {
    expect(
      storedFrom({
        now,
        currency: null,
        orders: [],
        ordersComplete: true,
        windowDays: 730,
        clicks: null,
        clicksComplete: true,
        clickDays: 180,
        refunds: null,
        segments: [],
        lists: []
      })
    ).toMatchObject({ v: 1, empty: true })
  })

  it('reads nothing while live Klaviyo is switched off, or while another read holds the claim', async () => {
    const off = workerDb()
    expect(
      await refreshCustomerInsights(off.db, 't1', {} as NodeJS.ProcessEnv)
    ).toBe('skipped')
    expect(off.rpc).not.toHaveBeenCalled()
    const held = workerDb(false)
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    expect(await refreshCustomerInsights(held.db, 't1', liveEnv)).toBe(
      'skipped'
    )
    expect(fetch).not.toHaveBeenCalled()
  })

  it('records the read, or the failure, and never throws', async () => {
    const ok = workerDb()
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: RequestInit) => {
        const answer = await account({
          method: (init.method ?? 'GET') as 'GET',
          url,
          headers: {},
          timeoutMs: 1000
        })
        return new Response(answer.body, { status: answer.status })
      })
    )
    expect(await refreshCustomerInsights(ok.db, 't1', liveEnv, () => now)).toBe(
      'read'
    )
    expect(ok.rpc).toHaveBeenCalledWith(
      'record_customer_insights',
      expect.objectContaining({ t: 't1', token: 'token-1' })
    )
    const refused = workerDb()
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('{}', { status: 401 }))
    )
    expect(await refreshCustomerInsights(refused.db, 't1', liveEnv)).toBe(
      'failed'
    )
    expect(refused.rpc).toHaveBeenCalledWith('fail_customer_insights_read', {
      t: 't1',
      token: 'token-1',
      reason: 'bad_key'
    })
  })

  it('runs after the page is sent, and not at all without the worker client', () => {
    const schedule = vi.fn()
    readCustomerInsightsSoon(null, 't1', schedule)
    expect(schedule).not.toHaveBeenCalled()
    readCustomerInsightsSoon(workerDb().db, 't1', schedule)
    expect(schedule).toHaveBeenCalledTimes(1)
  })
})
