import { describe, expect, it, vi } from 'vitest'
import {
  klaviyoClient,
  type KlaviyoTransport
} from '@/lib/providers/klaviyo/client'
import { readJourneyEvents } from './people-read'

vi.mock('server-only', () => ({}))

const now = Date.parse('2026-12-28T12:00:00Z')
const metrics: [id: string, name: string, from: string][] = [
  ['Join', 'Subscribed to List', 'Klaviyo'],
  ['Mine', 'Subscribed to List', 'Some app'],
  ['Cart', 'Added to Cart', 'Shopify'],
  ['Chk', 'Checkout Started', 'Shopify'],
  ['Sub', 'Subscription started on Recharge', 'Recharge'],
  ['End', 'Subscription cancelled on Recharge', 'Recharge'],
  ['Ord', 'Placed Order', 'Shopify']
]
const json = (body: unknown) => ({
  status: 200,
  headers: {},
  body: JSON.stringify(body)
})
const event = (profile: string) => ({
  type: 'event',
  attributes: { datetime: '2026-12-20T10:00:00+00:00', event_properties: {} },
  relationships: { profile: { data: { id: profile } } }
})
const read = async (
  events: (metric: string) => unknown,
  {
    more = () => true,
    sent = metrics,
    others = []
  }: {
    more?: () => boolean
    sent?: typeof metrics
    others?: string[]
  } = {}
) => {
  const asked: string[] = []
  const transport: KlaviyoTransport = async ({ url, method }) => {
    asked.push(`${method} ${decodeURIComponent(url)}`)
    if (url.includes('/api/metrics'))
      return json({
        data: sent.map(([id, name, integration]) => ({
          type: 'metric',
          id,
          attributes: { name, integration: { name: integration } }
        }))
      })
    const id = /metric_id,"(\w+)"/.exec(decodeURIComponent(url))![1]!
    // The older parts of a long history: every event here is of last week.
    if (decodeURIComponent(url).includes('less-or-equal(datetime'))
      return json({ data: [] })
    const answer = events(id)
    return answer === 'down'
      ? { status: 500, headers: {}, body: '' }
      : json(answer)
  }
  const client = klaviyoClient(`pk_${'a'.repeat(34)}`, {
    transport,
    maxWaits: 0
  })
  return { asked, read: await readJourneyEvents(client, now, more, others) }
}

describe('the events behind the group sizes', () => {
  it('reads only the time and the customer, from the right events', async () => {
    const { asked, read: found } = await read((id) => ({ data: [event(id)] }))
    const who = (key: keyof typeof found) =>
      found[key].events.map((e) => e.profile)
    expect(who('signedUp')).toEqual(['Join'])
    expect(who('left')).toEqual(['Cart', 'Chk'])
    expect(who('subStarted')).toEqual(['Sub'])
    expect(who('subEnded')).toEqual(['End'])
    expect(Object.values(found).every((f) => f.complete)).toBe(true)
    const events = asked.filter((a) => a.includes('/api/events'))
    expect(events).toHaveLength(5)
    for (const ask of events) {
      expect(ask).toMatch(/^GET /)
      expect(ask).toContain('fields[event]=datetime&')
    }
  })

  it('does not take an event the store never sent for nobody', async () => {
    const { read: found } = await read((id) => ({ data: [event(id)] }), {
      sent: metrics.filter(([id]) => !['End', 'Cart', 'Chk'].includes(id))
    })
    expect(found.subStarted.complete).toBe(true)
    // Else everyone who cancelled would count as a subscriber.
    expect(found.subEnded.complete).toBe(false)
    expect(found.left.complete).toBe(false)
    expect(found.signedUp.complete).toBe(true)
  })

  it('loses only the kind that failed', async () => {
    const { read: found } = await read((id) =>
      id === 'Cart' ? 'down' : { data: [event(id)] }
    )
    expect(found.left).toEqual({ events: [], complete: false })
    expect(found.signedUp.events).toHaveLength(1)
    expect(found.subEnded.complete).toBe(true)
  })

  it('is not complete when the customers are missing from it', async () => {
    const { read: found } = await read((id) => ({
      data: [{ ...event(id), relationships: {} }]
    }))
    expect(Object.values(found).filter((f) => f.complete)).toHaveLength(1)
    expect(found.orders.complete).toBe(true)
  })

  it('reads the orders of a second source, and who came back', async () => {
    const { read: found } = await read((id) => ({ data: [event(id)] }), {
      sent: [...metrics, ['Back', 'Subscription reactivated on X', 'X']],
      others: ['Ord2']
    })
    expect(found.orders.events.map((e) => e.profile)).toEqual(['Ord2'])
    expect(found.subStarted.events.map((e) => e.profile)).toEqual([
      'Sub',
      'Back'
    ])
  })

  it('does not count only the people who came back', async () => {
    const { read: found } = await read((id) => ({ data: [event(id)] }), {
      sent: [['Back', 'Subscription reactivated on X', 'X']]
    })
    expect(found.subStarted.complete).toBe(false)
  })

  it('does not call a cut list complete', async () => {
    const { read: found } = await read((id) => ({
      data: [event(id)],
      links: {
        next: `https://a.klaviyo.com/api/events?filter=equals(metric_id,"${id}")`
      }
    }))
    expect(found.signedUp.complete).toBe(false)
    expect(found.left.complete).toBe(false)
  })

  it('stops when its time is used up', async () => {
    const { asked, read: found } = await read(() => ({ data: [] }), {
      more: () => false
    })
    expect(asked.filter((a) => a.includes('/api/events'))).toEqual([])
    expect(found.left.complete).toBe(false)
  })
})
