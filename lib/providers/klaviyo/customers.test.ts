// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
import { klaviyoClient, type KlaviyoTransport } from './client'
import {
  customerEventsPath,
  readLongHistory,
  orderDiscounted,
  orderItems,
  readCustomerEvents,
  readGroups
} from './customers'

const key = 'pk_SAMPLE0123456789abcdefghij'
const always = () => true
const json = (body: unknown) => ({
  status: 200,
  headers: {},
  body: JSON.stringify(body)
})

const event = (
  id: string,
  profile: string | null,
  props: Record<string, unknown> = {}
) => ({
  type: 'event',
  id,
  attributes: {
    datetime: '2026-12-01T10:00:00+00:00',
    event_properties: props
  },
  relationships: {
    profile: { data: profile ? { type: 'profile', id: profile } : null },
    metric: { data: { type: 'metric', id: 'M1' } }
  }
})

describe('customer reads (AUD-INSIGHTS-001)', () => {
  it('asks for a metric’s events with only the fields it needs, 1,000 a page', () => {
    const path = customerEventsPath(
      'VZc9kn',
      new Date('2025-01-01T00:00:00.123Z'),
      ['$value', 'Discount Codes']
    )
    const url = new URL(path, 'https://a.klaviyo.com')
    expect(url.searchParams.get('fields[event]')).toBe(
      'datetime,event_properties.$value,event_properties.Discount Codes'
    )
    expect(url.searchParams.get('filter')).toBe(
      'equals(metric_id,"VZc9kn"),greater-than(datetime,2025-01-01T00:00:00Z)'
    )
    expect(url.searchParams.get('page[size]')).toBe('1000')
    expect(() => customerEventsPath('bad id"', new Date(), [])).toThrow()
  })

  describe('a long history (FLOW-JOURNEY-001)', () => {
    const now = Date.parse('2026-12-29T12:00:00.500Z')
    const day = 86_400_000
    /** One event a day for 40 days, answered as Klaviyo filters them. */
    const read = async (endless?: number, down?: number) => {
      const windows: [number, number][] = []
      const transport: KlaviyoTransport = async ({ url }) => {
        const filter = decodeURIComponent(url)
        const since = Date.parse(
          /greater-than\(datetime,([^)]+)\)/.exec(filter)![1]!
        )
        const until = Date.parse(
          /less-or-equal\(datetime,([^)]+)\)/.exec(filter)?.[1] ??
            '2027-01-01T00:00:00Z'
        )
        windows.push([since, until])
        if (
          down !== undefined &&
          now - down * day > since &&
          now - down * day <= until
        )
          return { status: 500, headers: {}, body: '' }
        const data = Array.from({ length: 40 }, (_, i) => now - i * day)
          .filter((at) => at > since && at <= until)
          .map((at) => ({
            type: 'event',
            attributes: { datetime: new Date(at).toISOString() },
            relationships: { profile: { data: { id: `p${at}` } } }
          }))
        const more = endless !== undefined && now - endless * day > since
        const inside = more && now - endless * day <= until
        return {
          status: 200,
          headers: {},
          body: JSON.stringify({ data, links: { next: inside ? url : null } })
        }
      }
      const found = await readLongHistory(
        klaviyoClient(key, { transport }),
        'M1',
        new Date(now - 40 * day),
        now,
        [],
        1,
        () => true
      )
      return { windows, found }
    }

    it('reads the parts at once, every event once and newest first', async () => {
      const { windows, found } = await read()
      expect(windows).toHaveLength(4)
      expect(found.complete).toBe(true)
      const at = found.records.map((r) => r.at)
      expect(new Set(at).size).toBe(40)
      expect(at).toHaveLength(40)
      expect(at).toEqual([...at].sort((a, b) => b - a))
    })

    it('leaves out what is older than a part it could not finish', async () => {
      const { found } = await read(15)
      expect(found.complete).toBe(false)
      expect(found.records.length).toBeGreaterThanOrEqual(19)
      expect(found.records.length).toBeLessThanOrEqual(21)
    })

    it('keeps the newer parts when Klaviyo fails on an older one', async () => {
      const { found } = await read(undefined, 25)
      expect(found.complete).toBe(false)
      expect(found.records.length).toBeGreaterThanOrEqual(19)
      expect(found.records.length).toBeLessThanOrEqual(21)
    })

    it('fails when the newest part fails', async () => {
      await expect(read(undefined, 2)).rejects.toMatchObject({
        kind: 'unavailable'
      })
    })
  })

  it('keeps each event’s customer id, follows the next page and skips events without one', async () => {
    const calls: string[] = []
    const transport: KlaviyoTransport = async (request) => {
      calls.push(request.method + ' ' + request.url)
      return request.url.includes('page%5Bcursor%5D') ||
        request.url.includes('cursor=2')
        ? json({
            data: [event('e3', 'P2', { $value: '20.5' })],
            links: { next: null }
          })
        : json({
            data: [event('e1', 'P1', { $value: 10 }), event('e2', null)],
            links: { next: 'https://a.klaviyo.com/api/events?cursor=2' }
          })
    }
    const read = await readCustomerEvents(
      klaviyoClient(key, { transport, maxWaits: 0 }),
      'M1',
      new Date('2025-01-01T00:00:00Z'),
      ['$value'],
      5,
      always
    )
    expect(read.records.map((r) => r.profile)).toEqual(['P1', 'P2'])
    expect(read).toMatchObject({ complete: true, skipped: 1 })
    expect(calls.every((c) => c.startsWith('GET '))).toBe(true)
  })

  it('stops at the page cap and says the read is not complete', async () => {
    const transport: KlaviyoTransport = async () =>
      json({
        data: [event('e1', 'P1')],
        links: { next: 'https://a.klaviyo.com/api/events?cursor=n' }
      })
    const read = await readCustomerEvents(
      klaviyoClient(key, { transport, maxWaits: 0 }),
      'M1',
      new Date(),
      [],
      2,
      always
    )
    expect(read.complete).toBe(false)
  })

  it('reads segment sizes, and reads again without them when Klaviyo refuses the size', async () => {
    const seen: string[] = []
    const transport: KlaviyoTransport = async (request) => {
      seen.push(request.url)
      if (request.url.includes('additional-fields'))
        return {
          status: 400,
          headers: {},
          body: '{"errors":[{"code":"invalid"}]}'
        }
      return json({
        data: [
          {
            type: 'segment',
            id: 'S1',
            attributes: { name: 'VIP', is_starred: true }
          }
        ],
        links: { next: null }
      })
    }
    const read = await readGroups(
      klaviyoClient(key, { transport, maxWaits: 0 }),
      'segments',
      always
    )
    expect(read.records).toEqual([
      { id: 'S1', name: 'VIP', people: null, active: true, starred: true }
    ])
    expect(seen).toHaveLength(2)
  })

  it('reads product names and discount codes from Shopify and other stores', () => {
    expect(orderItems({ Items: ['Case', 'Case', ' Cap '] })).toEqual([
      'Case',
      'Cap'
    ])
    expect(
      orderItems({ Items: [{ ProductName: 'Tote' }, { Other: 1 }] })
    ).toEqual(['Tote'])
    expect(orderItems({ ItemNames: ['Socks'] })).toEqual(['Socks'])
    expect(orderItems({})).toEqual([])
    expect(orderDiscounted({ 'Discount Codes': [] })).toBe(false)
    expect(orderDiscounted({ 'Discount Codes': ['IRENE15'] })).toBe(true)
    expect(orderDiscounted({ 'Total Discounts': '13.98' })).toBe(true)
    expect(orderDiscounted({ $value: 10 })).toBeNull()
  })
})
