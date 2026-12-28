import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  klaviyoClient,
  type KlaviyoTransport
} from '@/lib/providers/klaviyo/client'
import { recordedFlowsTransport } from '@/lib/providers/klaviyo/recorded-flows'
import type { ClientRequestContext } from '@/features/auth/domain/types'

vi.mock('server-only', () => ({}))
const world = vi.hoisted(() => ({
  connection: null as Record<string, unknown> | null,
  asked: [] as string[],
  mode: 'live',
  client: null as unknown
}))
vi.mock('@/lib/env/server', async (original) => ({
  ...(await original<object>()),
  getServerEnvironment: () => ({ AUTH_MODE: 'supabase', ADAPTER_MODE: 'real' })
}))
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => {
    const query = {
      select: () => query,
      eq: (column: string, value: string) => {
        if (column === 'tenant_id') world.asked.push(value)
        return query
      },
      maybeSingle: async () => ({ data: world.connection, error: null })
    }
    return { from: () => query }
  }
}))
vi.mock('@/features/connections/live-klaviyo', () => ({
  klaviyoMode: () => world.mode
}))
vi.mock('@/features/popups/lists', () => ({
  liveKlaviyoClient: async (_db: unknown, tenantId: string) => {
    world.asked.push(`client ${tenantId}`)
    return world.client
  }
}))
import type { Message } from './sequence'
import {
  checkJourney,
  emailDesign,
  flowView,
  forgetJourneys,
  journeyView
} from './read'

const store = (tenantId: string) =>
  ({ kind: 'client', tenantId, tenantRole: 'owner' }) as ClientRequestContext
const recorded = recordedFlowsTransport(() => new Date())
let calls: string[] = []
/** A live store whose welcome flow has its own name. */
const liveStore = (name: string, over?: KlaviyoTransport) => {
  const transport: KlaviyoTransport = async (r) => {
    calls.push(r.url)
    const answer = await (over ?? recorded)(r)
    return { ...answer, body: answer.body.replaceAll('New subs 2025', name) }
  }
  world.client = {
    client: klaviyoClient(`pk_${'0'.repeat(34)}`, { transport, maxWaits: 0 })
  }
}
const welcome = async (tenantId: string) => {
  const view = await journeyView(store(tenantId))
  return view.state === 'ready'
    ? view.journey.stages[1]!.slots[0]!.flows[0]?.name
    : view.state
}
const live = (updated_at = '2026-12-01T00:00:00Z') => ({
  status: 'connected',
  mode: 'live',
  updated_at
})

beforeEach(() => {
  forgetJourneys()
  calls = []
  world.asked = []
  world.mode = 'live'
  world.connection = live()
  liveStore('Store A')
})

describe('whose flows are shown', () => {
  it('asks only for the store of the person looking', async () => {
    await journeyView(store('a'))
    expect(new Set(world.asked)).toEqual(new Set(['a', 'client a']))
  })

  it('never shows one store what was read for another', async () => {
    expect(await welcome('a')).toBe('Store A FINAL')
    liveStore('Store B')
    expect(await welcome('b')).toBe('Store B FINAL')
    expect(await welcome('a')).toBe('Store A FINAL')
  })

  it('forgets what it read when the store connects another account', async () => {
    expect(await welcome('a')).toBe('Store A FINAL')
    world.connection = live('2026-12-27T00:00:00Z')
    liveStore('New account')
    expect(await welcome('a')).toBe('New account FINAL')
  })

  it('shows nothing remembered after a disconnect', async () => {
    await welcome('a')
    world.connection = null
    expect(await welcome('a')).toBe('not_connected')
    expect((await flowView(store('a'), 'FlwWel')).state).toBe('not_connected')
    world.connection = { ...live(), status: 'expired' }
    expect(await welcome('a')).toBe('reconnect')
  })
})

describe('reading once', () => {
  it('two views at once, and the next ones, share one read', async () => {
    await Promise.all([journeyView(store('a')), journeyView(store('a'))])
    const once = calls.length
    expect(new Set(calls).size).toBe(once)
    // Opening a flow, or its other path, asks nothing new.
    await flowView(store('a'), 'FlwPost')
    await journeyView(store('a'))
    expect(calls).toHaveLength(once)
  })

  it('Check now reads again, but not on every click', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      // Names remembered from another page are not taken for new ones.
      await flowView(store('a'), 'FlwPost')
      vi.setSystemTime(Date.now() + 60_000)
      await journeyView(store('a'))
      const metricReads = () =>
        calls.filter((url) => url.includes('/api/metrics')).length
      expect(metricReads()).toBe(1)
      await checkJourney(store('a'))
      expect(metricReads()).toBe(2)

      const once = calls.length
      await checkJourney(store('a'))
      expect(calls).toHaveLength(once)
      vi.setSystemTime(Date.now() + 21_000)
      await Promise.all([checkJourney(store('a')), checkJourney(store('a'))])
      expect(calls.length).toBeGreaterThan(once)
      expect(calls.length).toBeLessThanOrEqual(once * 2)
    } finally {
      vi.useRealTimers()
    }
  })

  it('a failed read is not remembered', async () => {
    liveStore('x', async () => ({ status: 503, headers: {}, body: '' }))
    expect((await journeyView(store('a'))).state).toBe('unavailable')
    liveStore('Store A')
    expect(await welcome('a')).toBe('Store A FINAL')
  })
})

describe('why flows cannot be shown', () => {
  const answering = (status: number) =>
    liveStore('x', async () => ({
      status,
      headers: { 'retry-after': '600' },
      body: ''
    }))
  it.each([
    [401, { state: 'reconnect' }],
    [403, { state: 'unavailable', retry: false }],
    [429, { state: 'unavailable', retry: true }],
    [503, { state: 'unavailable', retry: true }]
  ])('Klaviyo answers %i', async (status, expected) => {
    answering(status)
    expect(await journeyView(store('a'))).toMatchObject(expected)
    expect(await flowView(store('a'), 'FlwWel')).toMatchObject(expected)
  })

  it('says when live reading is off, and asks Klaviyo nothing', async () => {
    world.mode = 'sample'
    expect(await journeyView(store('a'))).toMatchObject({
      state: 'unavailable',
      retry: false
    })
    expect(calls).toEqual([])
  })

  it('a flow that is gone, or an id that is not one, is not found', async () => {
    expect((await flowView(store('a'), 'Gone')).state).toBe('not_found')
    calls = []
    expect((await flowView(store('a'), '../lists')).state).toBe('not_found')
    expect(calls).toEqual([])
  })
})

describe('an email’s design', () => {
  const message: Message = {
    kind: 'message',
    id: 'M',
    channel: 'email',
    status: 'live',
    name: null,
    filters: [],
    subject: 'Hi',
    preview: null,
    body: null,
    templateId: 'Tpl',
    testing: false,
    next: null
  }
  const template = (html: string) =>
    klaviyoClient(`pk_${'0'.repeat(34)}`, {
      transport: async () => ({
        status: 200,
        headers: {},
        body: JSON.stringify({
          data: { type: 'template', id: 'Tpl', attributes: { html } }
        })
      })
    })

  it('comes without scripts or links that work', async () => {
    const design = await emailDesign(
      template(
        '<p onclick="x()">Hello</p><script>steal()</script><a href="https://x.example">Go</a>'
      ),
      message
    )
    const html = 'html' in design ? design.html : ''
    expect(html).toContain('Hello')
    expect(html).not.toMatch(/<script|onclick|steal\(\)/)
  })

  it('says when there is none', async () => {
    expect(await emailDesign(template(''), message)).toEqual({
      missing: 'This email is plain text, so it has no design.'
    })
  })
})
