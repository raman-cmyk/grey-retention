import { beforeEach, describe, expect, it, vi } from 'vitest'

const world = vi.hoisted(() => ({
  kept: new Map<string, { value: unknown; at: number }>(),
  connection: {} as Record<string, unknown> | null,
  tenants: [] as unknown[]
}))
vi.mock('server-only', () => ({}))
vi.mock('@/features/journey/kept-reads', () => ({
  keptRead: async (tenant: string, store: string, name: string) =>
    world.kept.get(`${tenant}|${store}|${name}`) ?? null,
  keepRead: async (
    tenant: string,
    store: string,
    name: string,
    read: { value: unknown }
  ) => {
    world.kept.set(`${tenant}|${store}|${name}`, {
      value: read.value,
      at: Date.now()
    })
    return 'kept'
  }
}))

import {
  klaviyoClient,
  type KlaviyoResponse
} from '@/lib/providers/klaviyo/client'
import {
  readFlowDefinition,
  readMetricNames
} from '@/lib/providers/klaviyo/flow-definitions'
import { recordedFlowsTransport } from '@/lib/providers/klaviyo/recorded-flows'
import type { JourneyParts } from '@/features/journey/read'
import { namedFlow, readOneFlow } from './one-flow'
import { pageLinks } from './app-pages'
import { databaseGrosTools } from './tools'

const recorded = recordedFlowsTransport(() => new Date())
let asked: string[] = []
/** Klaviyo, but for what `answer` says otherwise. */
const klaviyo = (
  answer: (path: string) => KlaviyoResponse | null = () => null
) =>
  klaviyoClient(`pk_${'0'.repeat(34)}`, {
    maxWaits: 0,
    transport: async (request) => {
      asked.push(request.url)
      return answer(request.url) ?? recorded(request)
    }
  })
const down: KlaviyoResponse = { status: 503, headers: {}, body: '' }
const gone: KlaviyoResponse = {
  status: 404,
  headers: {},
  body: '{"errors":[]}'
}
const db = {
  from: () => {
    const q = {
      select: () => q,
      eq: (_: string, value: unknown) => {
        world.tenants.push(value)
        return q
      },
      maybeSingle: async () => ({ data: world.connection, error: null })
    }
    return q
  }
} as never
type Read = {
  results: unknown
  flows: unknown[]
  message: { words: string }
  messages: { step: string; kind: string; words: string }[]
  messages_left_out: number
}
const read = (
  question: unknown,
  id: string | null = null,
  client = klaviyo()
) =>
  readOneFlow(
    db,
    { tenant: 't1' },
    {
      id,
      question:
        question === null || typeof question === 'string'
          ? question
          : JSON.stringify(question)
    },
    { client }
  ) as Promise<Read>
const store = 't1:false:one'
const hour = 3_600_000
const keepFlows = async (ids: string[], age = hour) => {
  const client = klaviyo()
  const metrics = await readMetricNames(client, () => true)
  const parts: JourneyParts = {
    flows: await Promise.all(ids.map((id) => readFlowDefinition(client, id))),
    metrics: metrics.records,
    metricsComplete: true,
    lastEvents: new Map(),
    unread: [{ id: 'FlwBig', name: 'Birthday', status: 'live' }],
    listed: true,
    failed: false
  }
  world.kept.set(`t1|${store}|journey`, { value: parts, at: Date.now() - age })
  asked = []
}

beforeEach(async () => {
  world.kept.clear()
  world.tenants = []
  world.connection = {
    mode: 'live',
    status: 'connected',
    updated_at: 'one',
    account_currency: 'EUR'
  }
  await keepFlows(['FlwChk'])
})

describe('one flow for Ask GROS (GROS-SMART-005)', () => {
  it('finds it by his words and gives each message its own numbers', async () => {
    const r = await read({ flow: 'my checkout flow' })
    expect(r).toMatchObject({
      id: 'FlwChk',
      status: 'live',
      open: '/journey/FlwChk',
      starts_when: 'Starts checkout',
      profile_filters: ['Has not ordered since this started'],
      results: { period: 'last 30 days', whole_flow: { sent: 675 } },
      messages: [
        { kind: 'text', sent: 210, clicked: '22%', sales: '€1,480' },
        {
          kind: 'email',
          goes_out: '3.5 hours email',
          subject: 'Your order is waiting',
          sent: 264,
          clicked: '12%'
        },
        { kind: 'email', sent: 201 }
      ]
    })
    expect(world.tenants).toContain('t1')
    // The worker's own tool gives the same.
    const { data } = await databaseGrosTools(db, 't1', {
      client: klaviyo()
    }).execute({
      name: 'flow_detail',
      question: '{"flow":"checkout"}',
      id: null
    })
    expect(data).toMatchObject({ id: 'FlwChk', messages: r.messages })
    // The page button is ours, and only for this flow.
    expect(
      pageLinks(
        ['/journey/FlwChk', '/journey/Other'],
        [{ tool: { name: 'flow_detail', question: null, id: null }, data: r }]
      )
    ).toEqual([
      { href: '/journey/FlwChk', label: expect.stringContaining('Open ') }
    ])
  })

  it('asks Klaviyo for the numbers once, then uses the kept ones', async () => {
    const reports = () => asked.filter((p) => p.includes('report')).length
    await read(null, 'FlwChk')
    await read(null, 'FlwChk')
    expect(reports()).toBe(1)
    await read({ days: 90 }, 'FlwChk')
    expect(reports()).toBe(2)
  })

  it('reads what the emails say when asked, and one email in full', async () => {
    expect(JSON.stringify(await read(null, 'FlwChk'))).not.toContain(
      '"words":"<'
    )
    const all = await read({ words: true }, 'FlwChk')
    for (const m of all.messages.filter((m) => m.kind === 'email'))
      expect(m.words.length).toBeGreaterThan(10)
    const one = await read({ email: all.messages[1].step }, 'FlwChk')
    expect(one.message).toMatchObject({ subject: 'Your order is waiting' })
    expect(one.message.words).not.toMatch(/<[a-z]/)
    expect(await read({ email: 'Nope' }, 'FlwChk')).toHaveProperty('error')
  })

  it('says when the words can be inside the pictures', async () => {
    const design = (html: string) =>
      klaviyo((path) =>
        path.includes('/api/templates/')
          ? {
              status: 200,
              headers: {},
              body: JSON.stringify({
                data: {
                  type: 'template',
                  id: 'TC4',
                  attributes: {
                    editor_type: 'CODE',
                    html,
                    text: null,
                    updated: new Date().toISOString()
                  }
                }
              })
            }
          : null
      )
    const words = async (html: string) =>
      (await read({ email: 'C4' }, 'FlwChk', design(html))).message.words
    expect(await words('<p>Hi</p><img src="https://a.example/1.png">')).toBe(
      'Hi (Little text and 1 picture: words inside a picture cannot be read here.)'
    )
    // Short, but nothing is missing.
    expect(await words('<p>Hi, any questions?</p>')).toBe('Hi, any questions?')
    const long = await words(`<p>${'word '.repeat(2000)}</p>`)
    expect(long).toMatch(/\(more follows\)$/)
    expect(long.length).toBeLessThan(6_100)
  })

  it('says unknown when an email or the numbers do not come, never none', async () => {
    const r = await read(
      { words: true },
      'FlwChk',
      klaviyo((path) =>
        path.includes('report')
          ? { status: 429, headers: { 'retry-after': '900' }, body: '' }
          : path.includes('/api/templates/') ||
              path.includes('/api/flow-messages/')
            ? gone
            : null
      )
    )
    expect(r.results).toEqual({ none: expect.stringContaining('No numbers') })
    expect(r.messages[1]).not.toHaveProperty('sent')
    expect(r.messages[1].words).toBe('not read, unknown')
  })

  it('uses the kept flow when Klaviyo does not answer, and says from when', async () => {
    const r = await read(
      null,
      'FlwChk',
      klaviyo(() => down)
    )
    expect(r).toMatchObject({ id: 'FlwChk', read_at: expect.any(String) })
    // Too old to show. The older way would only wait for Klaviyo once more.
    await keepFlows(['FlwChk'], 8 * 24 * hour)
    expect(
      await read(
        null,
        'FlwChk',
        klaviyo(() => down)
      )
    ).toEqual({ error: expect.stringContaining('unknown') })
    // A key that may not read flows: the older way has its own sign-in.
    expect(
      await read(
        null,
        'FlwChk',
        klaviyo(() => ({ ...down, status: 403 }))
      )
    ).toBeNull()
  })

  it('lists the flows when his words name none or more than one', async () => {
    expect(await read({ flow: 'abandoned basket' })).toMatchObject({
      note: expect.stringContaining('No flow has these words'),
      flows: [
        { id: 'FlwChk', starts_when: 'Starts checkout' },
        { id: 'FlwBig', name: 'Birthday' }
      ]
    })
    expect((await read(null)).flows).toHaveLength(2)
    expect(
      await read(
        null,
        'Gone1',
        klaviyo(() => gone)
      )
    ).toEqual({ error: expect.stringContaining('no flow with this id') })
  })

  it('leaves a store without a live Klaviyo to the older way', async () => {
    world.connection = { ...world.connection, mode: 'fake' }
    expect(await read(null, 'FlwChk')).toBeNull()
    world.connection = null
    expect(await read(null, 'FlwChk')).toBeNull()
    expect(asked).toEqual([])
    const tool = {
      name: 'flow_detail' as const,
      question: null,
      id: 'FlwChk'
    }
    expect(
      await databaseGrosTools(db, 't1', { client: klaviyo() }).execute(tool)
    ).toMatchObject({ tool, data: { items: [{ id: 'FlwChk' }] } })
  })

  it('never uses what another Klaviyo account left behind', async () => {
    world.connection = { ...world.connection, updated_at: 'two' }
    expect(await read({ flow: 'checkout' })).toEqual({
      error: expect.stringContaining('Read flow_results first')
    })
  })

  const keptFlow = () => {
    const parts = [...world.kept.values()][0]!.value as JourneyParts
    const flow = parts.flows[0]!
    return {
      flow,
      put: (over: Partial<typeof flow>) => {
        parts.flows = [{ ...flow, ...over }]
      },
      parts
    }
  }
  const offline = () =>
    read(
      null,
      'FlwChk',
      klaviyo(() => down)
    )

  it('names the steps it cannot read', async () => {
    const { flow, put } = keptFlow()
    const actions = new Map(flow.actions)
    for (const [id, type] of [
      ['T1', 'ab-test'],
      ['T2', 'send-webhook'],
      ['T3', 'ab-test']
    ] as const)
      actions.set(id, { kind: 'other', id, type, next: null })
    put({ actions })
    expect((await offline()) as unknown).toMatchObject({
      steps_not_read: [
        { type: 'ab-test', count: 2 },
        { type: 'send-webhook', count: 1 }
      ]
    })
  })

  it('does not say that a store has no orders when the events are not all read', async () => {
    const { parts } = keptFlow()
    parts.metrics = []
    parts.metricsComplete = false
    const note = JSON.stringify((await offline()).results)
    expect(note).toContain('did not list all your events')
  })

  it('asks again soon when the kept numbers miss this flow', async () => {
    await read(null, 'FlwChk')
    const reports = () => asked.filter((p) => p.includes('report')).length
    const [, totals] = [...world.kept.entries()].find(([key]) =>
      key.includes('|totals:')
    )!
    ;(totals.value as { unknown: Set<string> }).unknown = new Set(['FlwChk'])
    totals.at = Date.now() - 5 * 60_000
    await read(null, 'FlwChk')
    expect(reports()).toBe(1)
    totals.at = Date.now() - hour
    expect(await read(null, 'FlwChk')).toMatchObject({
      results: { whole_flow: { sent: 675 } }
    })
    expect(reports()).toBe(2)
  })

  it('never cuts an emoji in two', async () => {
    const { put } = keptFlow()
    put({ name: `${'x'.repeat(89)}😀` })
    const { name } = (await offline()) as unknown as { name: string }
    expect(name).toBe('x'.repeat(89))
  })

  it('shortens many paths before it leaves out messages', async () => {
    const { flow, put } = keptFlow()
    const actions = new Map(flow.actions)
    const last = [...actions.values()].at(-1)!
    const way = (i: number) => ({
      name: `Path with a long name ${i}`,
      when: [],
      next: null
    })
    let before = last
    for (let i = 0; i < 20; i++) {
      const id = `S${i}`
      const split = {
        kind: 'split',
        id,
        name: null,
        rule: null,
        ways: Array.from({ length: 12 }, (_, n) => way(n))
      }
      if (before.kind === 'split') before.ways[0]!.next = id
      else actions.set(before.id, { ...before, next: id } as typeof last)
      actions.set(id, split as unknown as typeof last)
      before = split as unknown as typeof last
    }
    put({ actions })
    const r = (await offline()) as unknown as Record<string, unknown[]>
    expect(JSON.stringify(r).length).toBeLessThanOrEqual(9_000)
    expect(r.messages).toHaveLength(3)
    expect(r.splits!.length + Number(r.splits_left_out)).toBe(20)
  })

  it('stays inside what one tool result may hold', async () => {
    const [kept] = [...world.kept.values()]
    const flow = (kept!.value as JourneyParts).flows[0]!
    const actions = new Map(flow.actions)
    let last = [...actions.values()].at(-1)!
    for (let i = 0; i < 80; i++) {
      const id = `X${i}`
      actions.set(last.id, { ...last, next: id } as typeof last)
      last = { ...last, id, messageId: `M${id}`, next: null } as typeof last
      Object.assign(last, { subject: 'A long subject '.repeat(6) })
      actions.set(id, last)
    }
    ;(kept!.value as JourneyParts).flows = [{ ...flow, actions }]
    const r = await read(
      null,
      'FlwChk',
      klaviyo(() => down)
    )
    expect(JSON.stringify(r).length).toBeLessThanOrEqual(9_000)
    expect(r.messages.length + r.messages_left_out).toBe(83)
    expect(r.messages[0].step).toBe('C2')
  })
})

describe('the flow he means', () => {
  const flow = (id: string, name: string, status = 'live') => ({
    id,
    name,
    status
  })
  it('takes the one that is on when old drafts have the same name', () => {
    const flows = [
      flow('a', 'Welcome Series (old)', 'draft'),
      flow('b', 'Welcome Series'),
      flow('c', 'Winback 90 days')
    ]
    expect(namedFlow(flows, 'my welcome emails')).toMatchObject({ id: 'b' })
    expect(namedFlow(flows, 'win back')).toMatchObject({ id: 'c' })
    expect(namedFlow([...flows, flow('d', 'Welcome VIP')], 'welcome')).toEqual([
      flows[0],
      flows[1],
      flow('d', 'Welcome VIP')
    ])
    expect(namedFlow(flows, 'birthday')).toEqual([])
  })
})
