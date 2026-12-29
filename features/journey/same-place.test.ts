import { describe, expect, it, vi } from 'vitest'
import {
  KlaviyoError,
  type KlaviyoClient
} from '@/lib/providers/klaviyo/client'
import { inTheWay } from './same-place'

vi.mock('server-only', () => ({}))

const flows = (n: number) =>
  Array.from({ length: n }, (_x, i) => ({ id: `Flw${i}` }))
const winBack = (id: string) => ({
  data: {
    type: 'flow',
    id,
    attributes: {
      name: id,
      status: 'live',
      definition: {
        triggers: [{ type: 'metric', id: 'MtrOrd' }],
        entry_action_id: 'w',
        actions: [
          {
            id: 'w',
            type: 'time-delay',
            data: { unit: 'days', value: 90 },
            links: { next: 'm' }
          },
          { id: 'm', type: 'send-email', data: {}, links: { next: null } }
        ]
      }
    }
  }
})
const busy = (retryAfterSeconds: number) =>
  new KlaviyoError('rate_limited', {
    endpoint: '/api/flows',
    status: 429,
    retryAfterSeconds
  })

/** Klaviyo takes three of these a second and refuses the fourth. */
function klaviyo(refuse?: (call: number) => KlaviyoError | null) {
  let clock = 0
  let calls = 0
  const taken: number[] = []
  const client = {
    get: async (path: string) => {
      calls++
      const refused = refuse?.(calls)
      if (refused) throw refused
      if (taken.filter((at) => clock - at < 1000).length >= 3) throw busy(1)
      taken.push(clock)
      return winBack(/flows\/(\w+)/.exec(path)![1]!)
    }
  } as unknown as KlaviyoClient
  const pause = async (ms: number) => {
    clock += ms
  }
  return { client, pause, took: () => clock, calls: () => calls }
}

describe('reading the other flows an order starts (FLOW-110)', () => {
  it('keeps to Klaviyo’s three a second, however many flows there are', async () => {
    const k = klaviyo()
    expect(
      await inTheWay(k.client, 'order', flows(10), 'MtrOrd', () => {}, k.pause)
    ).toEqual({ same: null, unread: null })
    // Nothing was refused, so nothing was asked twice.
    expect(k.calls()).toBe(10)
    expect(k.took()).toBeLessThan(5_000)
  })

  it('waits out a short “too many at once”, and gives up on a long one', async () => {
    const short = klaviyo((call) => (call === 2 ? busy(1) : null))
    expect(
      await inTheWay(
        short.client,
        'order',
        flows(3),
        'MtrOrd',
        () => {},
        short.pause
      )
    ).toEqual({ same: null, unread: null })
    const long = klaviyo(() => busy(40))
    await expect(
      inTheWay(long.client, 'order', flows(1), 'MtrOrd', () => {}, long.pause)
    ).rejects.toMatchObject({ kind: 'rate_limited' })
    expect(long.took()).toBe(0)
  })

  it('stops when there is no time for more', async () => {
    const k = klaviyo()
    let left = 1
    const fits = () => {
      if (!left--) throw new Error('no time')
    }
    await expect(
      inTheWay(k.client, 'order', flows(6), 'MtrOrd', fits, k.pause)
    ).rejects.toThrow('no time')
    expect(k.calls()).toBe(3)
  })
})
