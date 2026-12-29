import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ClientRequestContext } from '@/features/auth/domain/types'
import {
  klaviyoClient,
  type KlaviyoTransport
} from '@/lib/providers/klaviyo/client'
import { recordedFlowsTransport } from '@/lib/providers/klaviyo/recorded-flows'

vi.mock('server-only', () => ({}))
type Row = Record<string, unknown> & { tenant_id: string; name: string }
const world = vi.hoisted(() => ({
  rows: [] as Row[],
  since: 'one',
  client: null as unknown,
  /** What runs after the page is sent. */
  later: [] as (() => Promise<unknown>)[]
}))
vi.mock('next/server', () => ({
  after: (task: () => Promise<unknown>) => world.later.push(task)
}))
vi.mock('@/lib/env/server', async (original) => ({
  ...(await original<object>()),
  getServerEnvironment: () => ({ AUTH_MODE: 'supabase', ADAPTER_MODE: 'real' })
}))
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => {
    const query = {
      select: () => query,
      eq: () => query,
      maybeSingle: async () => ({
        data: { mode: 'live', status: 'connected', updated_at: world.since },
        error: null
      })
    }
    return { from: () => query }
  }
}))
/** The kept reads' table, as the database answers. */
vi.mock('@/lib/supabase/service', () => ({
  createServiceClient: () => ({
    // The rules themselves are tested in journey_reads.test.sql.
    rpc: async (command: string, a: Record<string, string>) => {
      const old = world.rows.find(
        (r) => r.tenant_id === a.t && r.name === a.read_name
      )
      const row = {
        ...old,
        tenant_id: a.t!,
        name: a.read_name!,
        reading_since: null
      }
      const put = (more: object) => {
        world.rows = world.rows.filter((r) => r !== old)
        world.rows.push({ ...row, ...more })
      }
      if (command === 'forget_journey_read') {
        put({ value: null, forgotten_at: new Date().toISOString() })
        return { data: null, error: null }
      }
      const same = old?.value && old.source === a.read_source
      if (
        (old?.forgotten_at && a.begun! <= String(old.forgotten_at)) ||
        (same && a.begun! < String(old.begun_at))
      )
        return { data: 'older', error: null }
      if (same && old.whole && !a.is_whole)
        return { data: 'partial', error: null }
      put({
        source: a.read_source,
        value: a.read_value,
        whole: a.is_whole,
        begun_at: a.begun,
        read_at: new Date().toISOString()
      })
      return { data: 'kept', error: null }
    },
    from: () => {
      const tests: ((r: Row) => boolean)[] = []
      let act = (found: Row[]): unknown => found
      const run = () => ({
        data: act(world.rows.filter((r) => tests.every((t) => t(r)))),
        error: null
      })
      const query = {
        select: () => query,
        eq: (column: string, value: unknown) => {
          tests.push((r) => r[column] === value)
          return query
        },
        lte: (column: string, value: string) => {
          tests.push((r) => String(r[column]) <= value)
          return query
        },
        or: (rule: string) => {
          const before = rule.split('reading_since.lt.')[1]!
          tests.push(
            (r) => !r.reading_since || String(r.reading_since) < before
          )
          return query
        },
        update: (change: object) => {
          act = (found) => found.map((r) => Object.assign(r, change))
          return query
        },
        maybeSingle: async () => {
          const { data } = run()
          return { data: (data as Row[])[0] ?? null, error: null }
        },
        then: (done: (v: unknown) => unknown) =>
          Promise.resolve(run()).then(done)
      }
      return query
    }
  })
}))
vi.mock('@/features/connections/live-klaviyo', () => ({
  klaviyoMode: () => 'live'
}))
vi.mock('@/features/popups/lists', () => ({
  liveKlaviyoClient: async () => world.client
}))
import { pack, unpack } from './kept-reads'
import {
  flowResults,
  flowView,
  forgetFlows,
  forgetJourneys,
  journeyView,
  keepFlowsReady,
  liveView
} from './read'

const owner = (tenantId = 'a') =>
  ({ kind: 'client', tenantId, tenantRole: 'owner' }) as ClientRequestContext
const recorded = recordedFlowsTransport(() => new Date())
let calls = 0
const store = (name = 'New subs', over?: KlaviyoTransport) => {
  world.client = {
    client: klaviyoClient(`pk_${'0'.repeat(34)}`, {
      maxWaits: 0,
      transport: async (r) => {
        calls++
        const answer = await (over ?? recorded)(r)
        return {
          ...answer,
          body: answer.body.replaceAll('New subs 2025', name)
        }
      }
    })
  }
}
/** Another server answers: its memory is empty. */
const otherServer = () => forgetJourneys()
const hoursAgo = (hours: number) => {
  for (const row of world.rows)
    row.read_at = new Date(Date.now() - hours * 3_600_000).toISOString()
}
const kept = () => world.rows.find((r) => r.name === 'journey')?.value
const sent = async () => {
  for (const task of world.later.splice(0)) await task()
}
const names = async () => {
  const view = await journeyView(owner())
  if (view.state !== 'ready') throw new Error(view.state)
  return {
    updating: view.updating,
    text: JSON.stringify([view.journey.stages, view.journey.other])
  }
}
beforeEach(() => {
  world.rows = []
  world.later = []
  world.since = 'one'
  forgetJourneys()
  store()
  calls = 0
})

describe('the kept reads of the Flows pages (FLOW-SPEED-001)', () => {
  it('keeps maps and sets, also inside each other', () => {
    const value = {
      a: new Map([['x', { b: new Set([1, 2]), c: new Map([['y', null]]) }]]),
      d: [undefined, 'text']
    }
    expect(unpack(pack(value))).toEqual({ ...value, d: [null, 'text'] })
  })

  it('opens on another server without asking Klaviyo', async () => {
    const first = await names()
    const live = await liveView(owner(), 30)
    calls = 0
    otherServer()
    expect((await names()).text).toBe(first.text)
    expect(await liveView(owner(), 30)).toEqual({
      ...live,
      at: expect.any(Number)
    })
    expect(calls).toBe(0)
    expect(world.later).toHaveLength(0)
  })

  it('reads numbers again that were kept before each message had its own', async () => {
    await liveView(owner(), 30)
    const row = world.rows.find((r) => String(r.name).startsWith('totals:'))!
    const { messages, ...old } = unpack(row.value as never) as {
      messages: Map<string, unknown>
    }
    expect(messages.size).toBeGreaterThan(0)
    row.value = pack(old)
    otherServer()
    // The flow's own numbers show at once; its messages after the new read.
    expect(await flowResults(owner(), 'FlwChk', 30)).toMatchObject({
      total: { sent: 675 },
      messages: null,
      updating: true,
      at: expect.any(Number)
    })
    expect(world.later).toHaveLength(1)
    await sent()
    const now = await flowResults(owner(), 'FlwChk', 30)
    expect(now.state === 'ready' && now.messages?.get('MC4')?.sent).toBe(264)
    expect(world.later).toHaveLength(0)
  })

  it('keeps looking after a kept answer that was not whole', async () => {
    await liveView(owner(), 30)
    const row = world.rows.find((r) => String(r.name).startsWith('totals:'))!
    const whole = unpack(row.value as never) as object
    Object.assign(row, {
      value: pack({ ...whole, complete: false }),
      whole: false,
      read_at: new Date(Date.now() - 11 * 60_000).toISOString()
    })
    otherServer()
    const why = 'No numbers right now. Klaviyo did not give all of them.'
    // The page says so, and looks again by itself.
    expect(await liveView(owner(), 30)).toMatchObject({
      notes: [why],
      updating: true,
      at: expect.any(Number)
    })
    expect(await flowResults(owner(), 'FlwChk', 30)).toMatchObject({
      state: 'none',
      note: why,
      updating: true
    })
    await sent()
    expect((await flowResults(owner(), 'FlwChk', 30)).state).toBe('ready')
  })

  it('shows an older read at once and reads anew after the page', async () => {
    await names()
    hoursAgo(5)
    otherServer()
    store('Renamed')
    calls = 0
    const old = await names()
    expect(old.updating).toBe(true)
    expect(old.text).toContain('New subs')
    expect(calls).toBe(0)
    // Two views at once start one new read.
    await names()
    expect(world.later).toHaveLength(2)
    await world.later.shift()!()
    const once = calls
    expect(once).toBeGreaterThan(0)
    await sent()
    expect(calls).toBe(once)
    for (const server of [() => {}, otherServer]) {
      server()
      const now = await names()
      expect(now.updating).toBe(false)
      expect(now.text).toContain('Renamed')
    }
  })

  it('two servers do not start the same read twice', async () => {
    await names()
    hoursAgo(5)
    otherServer()
    await names()
    await names()
    calls = 0
    const [one, two] = world.later.splice(0)
    await Promise.all([one!(), two!()])
    const both = calls
    world.rows = []
    otherServer()
    calls = 0
    await names()
    expect(both).toBe(calls)
  })

  it('waits for Klaviyo when the copy is a week old', async () => {
    await names()
    hoursAgo(24 * 8)
    otherServer()
    store('Renamed')
    expect((await names()).text).toContain('Renamed')
  })

  it('never shows another store or another account', async () => {
    await names()
    otherServer()
    store('Second')
    const b = await journeyView(owner('b'))
    expect(JSON.stringify(b)).toContain('Second')
    world.since = 'two'
    otherServer()
    expect((await names()).text).toContain('Second')
  })

  it('a decision never uses an older copy', async () => {
    await names()
    hoursAgo(1)
    otherServer()
    store('Renamed')
    const view = await journeyView(owner(), { fresh: true })
    expect(JSON.stringify(view)).toContain('Renamed')
  })

  /** Holds every answer of Klaviyo until `go`. */
  const held = (name: string) => {
    let go = () => {}
    const gate = new Promise<void>((done) => (go = done))
    calls = 0
    store(name, async (r) => {
      await gate
      return recorded(r)
    })
    return () => go()
  }

  it('a flow turned on is not brought back by an older read', async () => {
    await names()
    hoursAgo(5)
    otherServer()
    const go = held('Old')
    await names()
    // The read behind the page is under way when the flow is turned on.
    const behind = sent()
    await vi.waitFor(() => expect(calls).toBeGreaterThan(0))
    await new Promise((done) => setTimeout(done, 5))
    await forgetFlows('a')
    go()
    await behind
    expect(kept()).toBeNull()
    otherServer()
    store('New')
    expect((await names()).text).toContain('New')
  })

  it('another server turns a flow on during a first read', async () => {
    const go = held('Old')
    const slow = names()
    await vi.waitFor(() => expect(calls).toBeGreaterThan(0))
    await new Promise((done) => setTimeout(done, 5))
    // The other server only shares the database, not this memory.
    const { forgetRead } = await import('./kept-reads')
    await forgetRead('a', 'journey')
    go()
    expect((await slow).text).toContain('Old')
    expect(kept()).toBeNull()
    forgetJourneys()
    store('New')
    expect((await names()).text).toContain('New')
    expect(kept()).not.toBeNull()
  })

  it('a flow remembered from before the change is not kept', async () => {
    store('Old')
    await flowView(owner(), 'FlwWel')
    await new Promise((done) => setTimeout(done, 5))
    const { forgetRead } = await import('./kept-reads')
    await forgetRead('a', 'journey')
    await new Promise((done) => setTimeout(done, 5))
    await names()
    expect(kept()).toBeNull()
  })

  it('a slow older read does not replace what Check now found', async () => {
    await names()
    hoursAgo(5)
    otherServer()
    const go = held('Old')
    await names()
    const behind = sent()
    await vi.waitFor(() => expect(calls).toBeGreaterThan(0))
    await new Promise((done) => setTimeout(done, 5))
    // Check now, on another server.
    otherServer()
    store('New')
    await journeyView(owner(), { fresh: true })
    otherServer()
    go()
    await behind
    expect((await names()).text).toContain('New')
  })

  it('Build shares the read behind the page', async () => {
    await names()
    hoursAgo(5)
    otherServer()
    await names()
    calls = 0
    const behind = sent()
    await vi.waitFor(() => expect(calls).toBeGreaterThan(0))
    await journeyView(owner(), { fresh: true })
    await behind
    const shared = calls
    otherServer()
    calls = 0
    await journeyView(owner(), { fresh: true })
    expect(shared).toBe(calls)
  })

  it('Check now with holes leaves the whole copy', async () => {
    await names()
    store('Renamed', async (r) =>
      /\/api\/flows\/Flw/.test(r.url)
        ? { status: 500, headers: {}, body: '' }
        : recorded(r)
    )
    otherServer()
    await journeyView(owner(), { fresh: true })
    otherServer()
    expect((await names()).text).toContain('New subs')
  })

  it('keeps a whole read when the new one has holes', async () => {
    await names()
    hoursAgo(5)
    otherServer()
    store('Renamed', async (r) =>
      /\/api\/flows\/Flw/.test(r.url)
        ? { status: 500, headers: {}, body: '' }
        : recorded(r)
    )
    await names()
    await sent()
    expect((await names()).text).toContain('New subs')
  })

  it('says so when the key stopped working', async () => {
    await names()
    hoursAgo(5)
    otherServer()
    store('x', async () => ({ status: 401, headers: {}, body: '' }))
    await names()
    await sent()
    expect((await journeyView(owner())).state).toBe('reconnect')
  })

  it('a flow opens from the read the list came from', async () => {
    await names()
    otherServer()
    calls = 0
    const view = await flowView(owner(), 'FlwWel')
    expect(view.state).toBe('ready')
    if (view.state === 'ready') expect(view.flow.actions).toBeInstanceOf(Map)
    expect(calls).toBe(0)
    // An older copy is not trusted for what the flow does now.
    hoursAgo(1)
    otherServer()
    await flowView(owner(), 'FlwWel')
    expect(calls).toBe(1)
  })

  it('Home reads the flows of a store without a copy, once', async () => {
    await keepFlowsReady(owner())
    expect(calls).toBe(0)
    await sent()
    expect(world.rows.map((r) => r.name)).toEqual(['journey'])
    calls = 0
    otherServer()
    await keepFlowsReady(owner())
    await sent()
    expect(calls).toBe(0)
  })
})
