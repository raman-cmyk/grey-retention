import { describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
import type { KlaviyoClient } from '@/lib/providers/klaviyo/client'
import { readTestOrders } from './orders'

const profile = (id: string, email: string) => ({
  type: 'profile',
  id,
  attributes: { email }
})
const order = (id: string, who: string, at: string, value: number) => ({
  type: 'event',
  id,
  attributes: { datetime: at, event_properties: { $value: value } },
  relationships: { profile: { data: { type: 'profile', id: who } } }
})
const client = (next: string | null = null) =>
  ({
    get: vi.fn(async (path: string) =>
      path.startsWith('/api/metrics')
        ? {
            data: [
              {
                type: 'metric',
                id: 'M1',
                attributes: {
                  name: 'Placed Order',
                  integration: { name: 'Shopify' }
                }
              }
            ]
          }
        : path.startsWith('/api/profiles')
          ? {
              data: [
                profile('P1', 'Ana@example.com'),
                profile('P2', 'bo@example.com')
              ]
            }
          : {
              data: [
                order('1', 'P1', '2026-12-20T10:00:00Z', 40),
                order('2', 'P2', '2026-12-21T10:00:00Z', 60.5),
                order('3', 'P2', '2026-12-22T10:00:00Z', 20),
                order('4', 'P9', '2026-12-22T10:00:00Z', 500)
              ],
              links: { next }
            }
    ),
    next: vi.fn(async () => ({ data: [], links: { next } }))
  }) as unknown as KlaviyoClient
const test = {
  startedAt: '2026-12-19T00:00:00Z',
  people: [
    // Ordered before signing up: not from the popup.
    { email: 'ana@example.com', arm: 'a' as const, at: '2026-12-20T12:00:00Z' },
    { email: 'bo@example.com', arm: 'b' as const, at: '2026-12-20T12:00:00Z' }
  ]
}

describe('orders of each side (POP-OFFER-TEST-001)', () => {
  it('counts only orders after the sign-up, by the side that person was on', async () => {
    expect(await readTestOrders(client(), test, 'USD', () => true)).toEqual({
      a: { people: 0, orders: 0, value: 0 },
      b: { people: 1, orders: 2, value: 80.5 },
      currency: 'USD'
    })
  })
  it('gives nothing when not everything was read', async () => {
    let calls = 0
    expect(
      await readTestOrders(client(), test, 'USD', () => ++calls < 2)
    ).toBeNull()
    expect(
      await readTestOrders(
        client('https://a.klaviyo.com/api/events?page=2'),
        test,
        'USD',
        () => true
      )
    ).toBeNull()
  })
})
