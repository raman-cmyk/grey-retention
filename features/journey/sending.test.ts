import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))

import {
  klaviyoClient,
  type KlaviyoResponse,
  type KlaviyoTransport
} from '@/lib/providers/klaviyo/client'
import type { BuiltFlow } from './built'
import { recipes } from './recipes'
import {
  journeySettings,
  readFlowNow,
  sendingPorts,
  setFlowSending,
  type SendingPorts
} from './sending'

const flowId = '1a2b3c4d-0000-4000-8000-000000000901'
const own = 'FlwOwn'

const built = (save: Partial<NonNullable<BuiltFlow['save']>> | null = {}) =>
  ({
    id: flowId,
    kind: 'cart',
    name: 'Left a cart',
    ready: 2,
    emails: [],
    save: save && {
      state: 'saved',
      klaviyoFlow: own,
      note: '',
      held: true,
      sending: null,
      ...save
    }
  }) as BuiltFlow

type Status = 'draft' | 'live' | 'manual'
type Flow = {
  id: string
  name: string
  metric: string
  status: Status
  archived?: boolean
  triggers?: { type: string; id?: string }[]
  /** What stops it; GROS's own flows stop on an order. */
  stop?: string | null
  /** Who agreed; GROS's own flows ask for it (FLOW-113). */
  agreed?: false
  /** The owner added a text in Klaviyo that asks nobody (FLOW-115). */
  openText?: true
  /** Days until its first email; none: only its trigger is known. */
  firstDay?: number
  /** Only people with this many orders: an operator and a number. */
  orders?: [operator: string, value: number]
  /** Waits until a product is back in stock. */
  restock?: true
}
const agreed = {
  condition_groups: [
    {
      conditions: [
        {
          type: 'profile-marketing-consent',
          consent: {
            channel: 'email',
            can_receive_marketing: true,
            consent_status: { subscription: 'subscribed' }
          }
        }
      ]
    }
  ]
}
type Sent = { method: string; path: string; body: unknown }
/** A made-up Klaviyo account that keeps each flow's status. */
function account(
  over: {
    flows?: Flow[]
    /** Answers before the account's own. `lost`: done, but no answer came. */
    first?: (sent: Sent) => KlaviyoResponse | 'lost' | 'ignored' | null
    /** Orders reach this account from a second place too. */
    twoStores?: boolean
  } = {}
) {
  const flows: Flow[] = over.flows ?? [
    {
      id: own,
      name: 'GROS · Left a cart (1a2b3c4d)',
      metric: 'MtrCart',
      status: 'draft'
    }
  ]
  const sent: Sent[] = []
  const json = (status: number, body: unknown): KlaviyoResponse => ({
    status,
    headers: {},
    body: JSON.stringify(body)
  })
  const record = (f: Flow) => ({
    type: 'flow',
    id: f.id,
    attributes: {
      name: f.name,
      status: f.status,
      archived: !!f.archived,
      definition: {
        triggers: f.triggers ?? [
          { type: f.metric.startsWith('Lst') ? 'list' : 'metric', id: f.metric }
        ],
        profile_filter: {
          condition_groups: [
            ...(f.stop === null
              ? []
              : [
                  {
                    conditions: [
                      { type: 'profile-metric', metric_id: f.stop ?? 'MtrOrd' }
                    ]
                  }
                ]),
            ...(f.orders
              ? [
                  {
                    conditions: [
                      {
                        type: 'profile-metric',
                        metric_id: f.metric.startsWith('MtrOr')
                          ? f.metric
                          : 'MtrOrd',
                        measurement: 'count',
                        measurement_filter: {
                          type: 'numeric',
                          operator: f.orders[0],
                          value: f.orders[1]
                        },
                        timeframe_filter: { type: 'date', operator: 'alltime' }
                      }
                    ]
                  }
                ]
              : [])
          ]
        },
        entry_action_id: 'w',
        actions: [
          {
            id: 'w',
            // GROS cannot tell how long this one takes.
            type: f.restock
              ? 'back-in-stock-delay'
              : f.firstDay === undefined
                ? 'target-date'
                : 'time-delay',
            data: { unit: 'days', value: f.firstDay },
            links: { next: 'm' }
          },
          {
            id: 'm',
            type: 'send-email',
            data: {
              status: 'live',
              message: {
                name: 'Email 1',
                ...(f.agreed === false ? {} : { additional_filters: agreed })
              }
            },
            links: { next: f.openText ? 't' : null }
          },
          ...(f.openText
            ? [
                {
                  id: 't',
                  type: 'send-sms',
                  data: { status: 'live', message: { name: 'My text' } },
                  links: { next: null }
                }
              ]
            : [])
        ]
      }
    }
  })
  const transport: KlaviyoTransport = async (request) => {
    const url = new URL(request.url)
    const body = request.body ? JSON.parse(request.body) : null
    const call = { method: request.method, path: url.pathname, body }
    sent.push(call)
    const early = over.first?.(call) ?? null
    if (early && early !== 'lost' && early !== 'ignored') return early
    if (url.pathname === '/api/metrics')
      return json(200, {
        data: [
          ['MtrCart', 'Added to Cart', 'API'],
          ['MtrChk', 'Checkout Started', 'Shopify'],
          ['MtrOrd', 'Placed Order', 'Shopify'],
          ['MtrBis', 'Subscribed to Back in Stock', 'Klaviyo'],
          ...(over.twoStores ? [['MtrOr2', 'Placed Order', 'API']] : [])
        ].map(([id, metric, from]) => ({
          type: 'metric',
          id,
          attributes: { name: metric, integration: { name: from } }
        })),
        links: { next: null }
      })
    const started = /^\/api\/(?:metrics|lists)\/(\w+)\/flow-triggers$/.exec(
      url.pathname
    )
    if (request.method === 'GET' && started)
      return json(200, {
        data: flows.filter((f) => f.metric === started[1]).map(record)
      })
    const one = /^\/api\/flows\/(\w+)$/.exec(url.pathname)
    const flow = flows.find((f) => f.id === one?.[1])
    if (one && !flow) return json(404, { errors: [{ code: 'not_found' }] })
    if (flow && request.method === 'GET')
      return json(200, { data: record(flow) })
    if (flow && request.method === 'PATCH') {
      if (early !== 'ignored') flow.status = body.data.attributes.status
      return early === 'lost'
        ? json(503, { errors: [{ code: 'unavailable' }] })
        : json(200, { data: record(flow) })
    }
    return json(404, { errors: [{ code: 'not_found' }] })
  }
  const client = klaviyoClient(`pk_${'0'.repeat(34)}`, {
    transport,
    maxWaits: 0
  })
  const writes = () =>
    sent.filter((s) => s.method !== 'GET').map((s) => `${s.method} ${s.path}`)
  return { client, flows, sent, writes }
}

function record(over: Partial<SendingPorts> = {}) {
  const marks: string[] = []
  /** What was recorded as asked, before and after Klaviyo answered. */
  const asks: (string | null)[] = []
  const ports: SendingPorts = {
    async ask(asked) {
      asks.push(asked)
      return true
    },
    async mark(sending, klaviyoFlow) {
      marks.push(`${sending} ${klaviyoFlow}`)
      return true
    },
    ...over
  }
  return { marks, asks, ports }
}

const turn = (
  a: ReturnType<typeof account>,
  r: ReturnType<typeof record>,
  want: 'live' | 'off',
  over: Partial<Parameters<typeof setFlowSending>[0]> = {}
) =>
  setFlowSending({
    flow: built(),
    want,
    client: a.client,
    ports: r.ports,
    ...over
  })

const other = (over: Partial<Flow> = {}): Flow => ({
  id: 'FlwTheirs',
  name: 'Abandoned cart (old)',
  metric: 'MtrCart',
  status: 'live',
  ...over
})
const mine = (status: Status = 'draft'): Flow => ({
  id: own,
  name: 'GROS · Left a cart (1a2b3c4d)',
  metric: 'MtrCart',
  status
})

beforeEach(() => vi.stubEnv('KLAVIYO_WRITE_LOCK', 'unlocked'))
afterEach(() => vi.unstubAllEnvs())

describe('turning a saved flow on (FLOW-104)', () => {
  it('turns on the flow GROS recorded, and says on only when Klaviyo does', async () => {
    const a = account()
    const r = record()
    expect(await turn(a, r, 'live')).toEqual({ state: 'live', changed: true })
    expect(a.writes()).toEqual([`PATCH /api/flows/${own}`])
    expect(a.sent.find((s) => s.method === 'PATCH')!.body).toEqual({
      data: { type: 'flow', id: own, attributes: { status: 'live' } }
    })
    // Read before, checked the event's flows, changed, read back.
    expect(a.sent.at(-1)).toMatchObject({
      method: 'GET',
      path: `/api/flows/${own}`
    })
    expect(r.marks).toEqual([`live ${own}`])
  })

  it.each([
    ['is live', other()],
    ['is set to manual', other({ status: 'manual' })]
  ])(
    'stops when another flow started by the same event %s',
    async (_w, theirs) => {
      const a = account({ flows: [mine(), theirs] })
      const r = record()
      const result = await turn(a, r, 'live')
      expect(result).toMatchObject({ state: 'refused' })
      expect((result as { note: string }).note).toContain(
        '“Abandoned cart (old)”'
      )
      expect((result as { note: string }).note).toContain('Nothing was changed')
      expect(a.writes()).toEqual([])
      expect(a.flows[0]!.status).toBe('draft')
      expect(r.marks).toEqual([])
    }
  )

  it.each([
    ['a draft', other({ status: 'draft' })],
    ['archived', other({ archived: true })],
    ['started by another event', other({ metric: 'MtrChk' })]
  ])('is not stopped by another flow that is %s', async (_w, theirs) => {
    const a = account({ flows: [mine(), theirs] })
    expect(await turn(a, record(), 'live')).toEqual({
      state: 'live',
      changed: true
    })
  })

  it('never reads an answer it cannot read in full as "no other flow"', async () => {
    for (const answer of [
      { data: [{ type: 'flow' }] },
      { data: 'nothing' },
      { data: [], links: { next: 'https://a.klaviyo.com/api/more' } }
    ]) {
      const a = account({
        flows: [mine(), other()],
        first: (s) =>
          s.path.endsWith('/flow-triggers')
            ? { status: 200, headers: {}, body: JSON.stringify(answer) }
            : s.path === '/api/more'
              ? { status: 503, headers: {}, body: '{}' }
              : null
      })
      const r = record()
      expect(await turn(a, r, 'live')).toMatchObject({ state: 'refused' })
      expect(a.writes()).toEqual([])
      expect(r.marks).toEqual([])
    }
  })

  it('does not turn on a flow that no longer starts on the cart event', async () => {
    const a = account({ flows: [{ ...mine(), metric: 'MtrOrd' }] })
    const result = await turn(a, record(), 'live')
    expect(result).toMatchObject({ state: 'refused' })
    expect((result as { note: string }).note).toContain('no longer starts')
    expect(a.writes()).toEqual([])
  })

  it('changes nothing when the flow is already on', async () => {
    const a = account({ flows: [mine('live')] })
    const r = record()
    expect(await turn(a, r, 'live')).toEqual({ state: 'live', changed: false })
    expect(a.writes()).toEqual([])
    expect(r.marks).toEqual([`live ${own}`])
  })

  it('says the flow is gone when Klaviyo no longer has it', async () => {
    const a = account({ flows: [] })
    const r = record()
    expect(await turn(a, r, 'live')).toEqual({ state: 'gone' })
    expect(a.writes()).toEqual([])
    expect(r.marks).toEqual([`gone ${own}`])
  })

  it('does not touch an archived flow', async () => {
    const a = account({ flows: [{ ...mine(), archived: true }] })
    expect(await turn(a, record(), 'live')).toMatchObject({ state: 'refused' })
    expect(a.writes()).toEqual([])
  })

  it('reads Klaviyo again after an answer that never came back', async () => {
    const a = account({ first: (s) => (s.method === 'PATCH' ? 'lost' : null) })
    const r = record()
    expect(await turn(a, r, 'live')).toEqual({ state: 'live', changed: true })
    expect(a.writes()).toHaveLength(1)
  })

  it('does not say on when Klaviyo has not confirmed it', async () => {
    const a = account({
      first: (s) => (s.method === 'PATCH' ? 'ignored' : null)
    })
    const r = record()
    const result = await turn(a, r, 'live')
    expect(result).toMatchObject({ state: 'unsure' })
    expect((result as { note: string }).note).toContain('has not confirmed')
    expect(r.marks).toEqual([])
    // One write, never repeated.
    expect(a.writes()).toHaveLength(1)
  })

  it('tells a refusal in plain words and records nothing', async () => {
    const a = account({
      first: (s) =>
        s.method === 'PATCH'
          ? {
              status: 403,
              headers: {},
              body: JSON.stringify({ errors: [{ code: 'permission_denied' }] })
            }
          : null
    })
    const r = record()
    const result = await turn(a, r, 'live')
    expect(result).toMatchObject({ state: 'refused' })
    expect((result as { note: string }).note).toContain(
      'write permission for Flows'
    )
    expect(r.marks).toEqual([])
  })

  it('asks Klaviyo nothing while the write lock is on', async () => {
    vi.stubEnv('KLAVIYO_WRITE_LOCK', '')
    const a = account()
    const r = record()
    const result = await turn(a, r, 'live')
    expect(result).toMatchObject({ state: 'refused' })
    expect((result as { note: string }).note).toContain('switched off')
    expect(a.sent).toEqual([])
    expect(r.marks).toEqual([])
  })

  it('turns on only for the store whose key the lock is released for', async () => {
    vi.stubEnv('KLAVIYO_WRITE_LOCK', 'only:pk_AAAAA:0000')
    const other = account()
    expect(await turn(other, record(), 'live')).toMatchObject({
      state: 'refused'
    })
    expect(other.sent).toEqual([])
    vi.stubEnv('KLAVIYO_WRITE_LOCK', 'only:pk_00000:0000')
    expect((await turn(account(), record(), 'live')).state).not.toBe('refused')
  })

  it('needs a flow that is saved in Klaviyo', async () => {
    const a = account()
    for (const flow of [
      built(null),
      built({ state: 'paused', klaviyoFlow: null }),
      built({ state: 'saved', klaviyoFlow: null })
    ])
      expect(await turn(a, record(), 'live', { flow })).toMatchObject({
        state: 'refused'
      })
    expect(a.sent).toEqual([])
  })

  it('starts no change it has no time left to check', async () => {
    const a = account()
    let clock = 0
    const result = await turn(a, record(), 'live', {
      // Every look at the clock is ten seconds later.
      now: () => (clock += 10_000),
      budgetMs: 40_000
    })
    expect(result).toMatchObject({ state: 'refused' })
    expect((result as { note: string }).note).toContain('Nothing was changed')
    expect(a.writes()).toEqual([])
  })
})

const no = (status: number, code = 'invalid'): KlaviyoResponse => ({
  status,
  headers: {},
  body: JSON.stringify({ errors: [{ code }] })
})

describe('never saying on or off on a guess (FLOW-104)', () => {
  it('stops when it cannot tell whether another flow is on', async () => {
    for (const attributes of [
      { name: 'Abandoned cart' },
      { name: 'Abandoned cart', status: 'paused', archived: false }
    ]) {
      const a = account({
        first: (s) =>
          s.path.endsWith('/flow-triggers')
            ? {
                status: 200,
                headers: {},
                body: JSON.stringify({
                  data: [
                    {
                      type: 'flow',
                      id: own,
                      attributes: { name: 'x', status: 'draft' }
                    },
                    { type: 'flow', id: 'FlwTheirs', attributes }
                  ]
                })
              }
            : null
      })
      const r = record()
      const result = await turn(a, r, 'live')
      expect(result).toMatchObject({ state: 'refused' })
      expect((result as { note: string }).note).toContain('“Abandoned cart”')
      expect(a.writes()).toEqual([])
      expect(r.asks).toEqual([])
    }
  })

  it('finds a live flow on a later page of the list', async () => {
    const page = (data: object[], next: string | null): KlaviyoResponse => ({
      status: 200,
      headers: {},
      body: JSON.stringify({ data, links: { next } })
    })
    const row = (id: string, name: string, status: string) => ({
      type: 'flow',
      id,
      attributes: { name, status, archived: false }
    })
    let asked = 0
    const a = account({
      first: (s) =>
        s.path.endsWith('/flow-triggers')
          ? asked++
            ? page([row('FlwTheirs', 'Old cart', 'live')], null)
            : page(
                [row(own, 'Mine', 'draft')],
                'https://a.klaviyo.com/api/metrics/MtrCart/flow-triggers?page[cursor]=2'
              )
          : null
    })
    const result = await turn(a, record(), 'live')
    expect(result).toMatchObject({ state: 'refused' })
    expect(asked).toBe(2)
    expect((result as { note: string }).note).toContain('“Old cart”')
    expect(a.writes()).toEqual([])
  })

  it('records what it asks before asking, and asks nothing it cannot record', async () => {
    const order: string[] = []
    const a = account({
      first: (s) => {
        if (s.method === 'PATCH') order.push('klaviyo')
        return null
      }
    })
    const r = record({
      async ask(asked) {
        order.push(`ask ${asked}`)
        return true
      }
    })
    await turn(a, r, 'live')
    expect(order).toEqual(['ask live', 'klaviyo'])

    const b = account()
    for (const ask of [
      async () => false,
      async () => {
        throw new Error('down')
      }
    ])
      expect(await turn(b, record({ ask }), 'live')).toMatchObject({
        state: 'refused'
      })
    expect(b.writes()).toEqual([])
  })

  it('keeps the record of an unconfirmed change, and takes it back after a clear no', async () => {
    const lost = record()
    await turn(
      account({ first: (s) => (s.method === 'PATCH' ? 'ignored' : null) }),
      lost,
      'live'
    )
    expect(lost.asks).toEqual(['live'])
    for (const status of [401, 403, 429, 400, 409]) {
      const a = account({
        first: (s) => (s.method === 'PATCH' ? no(status) : null)
      })
      const r = record()
      expect(await turn(a, r, 'live')).toMatchObject({ state: 'refused' })
      expect(r.asks).toEqual(['live', null])
      expect(r.marks).toEqual([])
      expect(a.writes()).toHaveLength(1)
    }
  })

  it('believes what Klaviyo shows over a refusal it gave', async () => {
    // Refused, yet the flow is on: never "nothing was changed".
    const flows = [mine()]
    const a = account({
      flows,
      first: (s) => {
        if (s.method !== 'PATCH') return null
        flows[0]!.status = 'live'
        return no(400)
      }
    })
    const r = record()
    expect(await turn(a, r, 'live')).toEqual({ state: 'live', changed: true })
    expect(r.marks).toEqual([`live ${own}`])
  })

  it('takes Klaviyo’s own answer to the change when the check after it fails', async () => {
    let changed = false
    const failing = (s: Sent) => {
      if (s.method === 'PATCH') changed = true
      else if (changed) return no(503)
      return null
    }
    const r = record()
    expect(await turn(account({ first: failing }), r, 'live')).toEqual({
      state: 'live',
      changed: true
    })

    // Neither answer can be read: unsure, and never "nothing was changed".
    changed = false
    const both = record()
    const result = await turn(
      account({
        first: (s) => {
          if (s.method === 'PATCH') {
            changed = true
            return no(503)
          }
          return changed ? no(503) : null
        }
      }),
      both,
      'live'
    )
    expect(result).toMatchObject({ state: 'unsure' })
    expect((result as { note: string }).note).toContain('may be on')
    expect((result as { note: string }).note).not.toContain('Nothing was')
    expect(both.asks).toEqual(['live'])
    expect(both.marks).toEqual([])
  })

  it('asks Klaviyo again before it calls a flow gone', async () => {
    // A 404 to the change alone, while the flow is still there.
    const a = account({
      first: (s) => (s.method === 'PATCH' ? no(404, 'not_found') : null)
    })
    const r = record()
    expect(await turn(a, r, 'live')).toMatchObject({ state: 'refused' })
    expect(r.marks).toEqual([])
  })

  it('leaves a flow the owner set to manual as it is', async () => {
    const a = account({ flows: [mine('manual')] })
    const result = await turn(a, record(), 'live')
    expect(result).toMatchObject({ state: 'refused' })
    expect((result as { note: string }).note).toContain('manual')
    expect(a.writes()).toEqual([])
  })

  it('still reads the status back when the change took all the time left', async () => {
    let clock = 0
    const a = account({
      first: (s) => {
        if (s.method === 'PATCH') clock += 60_000
        return null
      }
    })
    expect(await turn(a, record(), 'live', { now: () => clock })).toEqual({
      state: 'live',
      changed: true
    })
    expect(a.sent.at(-1)!.method).toBe('GET')
  })
})

describe('turning a saved flow off (FLOW-104)', () => {
  it('turns it off and says off only when Klaviyo does', async () => {
    const a = account({ flows: [mine('live'), other()] })
    const r = record()
    expect(await turn(a, r, 'off')).toEqual({ state: 'off', changed: true })
    expect(a.sent.find((s) => s.method === 'PATCH')!.body).toEqual({
      data: { type: 'flow', id: own, attributes: { status: 'draft' } }
    })
    // Turning off never waits on what other flows do.
    expect(a.sent.some((s) => s.path.endsWith('/flow-triggers'))).toBe(false)
    expect(a.flows[0]!.status).toBe('draft')
    expect(a.flows[1]!.status).toBe('live')
    expect(r.marks).toEqual([`off ${own}`])
  })

  it('also turns off a flow set to manual', async () => {
    const a = account({ flows: [mine('manual')] })
    expect(await turn(a, record(), 'off')).toEqual({
      state: 'off',
      changed: true
    })
  })

  it('warns that it may still be sending when Klaviyo has not confirmed', async () => {
    const a = account({
      flows: [mine('live')],
      first: (s) => (s.method === 'PATCH' ? 'ignored' : null)
    })
    const r = record()
    const result = await turn(a, r, 'off')
    expect(result).toMatchObject({ state: 'unsure' })
    expect((result as { note: string }).note).toContain('may still be sending')
    expect(r.marks).toEqual([])
  })

  it('changes nothing when it is already off', async () => {
    const a = account()
    const r = record()
    expect(await turn(a, r, 'off')).toEqual({ state: 'off', changed: false })
    expect(a.writes()).toEqual([])
    expect(r.marks).toEqual([`off ${own}`])
  })
})

describe('reading a flow’s status in Klaviyo', () => {
  it('reads live, manual, draft and archived, and gone for a 404', async () => {
    const a = account({
      flows: [mine('live'), { ...other(), archived: true, status: 'manual' }]
    })
    expect(await readFlowNow(a.client, own)).toEqual({
      status: 'live',
      archived: false
    })
    expect(await readFlowNow(a.client, 'FlwTheirs')).toEqual({
      status: 'manual',
      archived: true
    })
    expect(await readFlowNow(a.client, 'FlwNone')).toBe('gone')
  })

  it('does not take an odd answer or another flow’s record for this flow', async () => {
    for (const body of [
      { data: [] },
      { data: { type: 'flow', id: 'FlwElse', attributes: { status: 'live' } } }
    ]) {
      const a = account({
        first: () => ({ status: 200, headers: {}, body: JSON.stringify(body) })
      })
      await expect(readFlowNow(a.client, own)).rejects.toMatchObject({
        kind: 'invalid_response'
      })
    }
  })

  it('does not call a refusal that is not a 404 "gone"', async () => {
    const a = account({
      first: () => ({ status: 400, headers: {}, body: '{"errors":[{}]}' })
    })
    await expect(readFlowNow(a.client, own)).rejects.toMatchObject({
      kind: 'rejected'
    })
  })
})

describe('the record and the setting in the database', () => {
  const tenant = '00000000-0000-4000-8000-000000000101'
  const actor = '00000000-0000-4000-8000-000000000001'

  it('records what Klaviyo confirmed through the server’s command', async () => {
    const rpc = vi.fn(async () => ({ data: true, error: null }))
    const ports = sendingPorts({ rpc } as never, tenant, flowId, actor)
    expect(await ports.mark('live', own)).toBe(true)
    expect(rpc).toHaveBeenCalledWith('mark_journey_flow_sending', {
      t: tenant,
      flow: flowId,
      klaviyo_flow: own,
      sending: 'live',
      actor
    })
    expect(await ports.ask('live', own)).toBe(true)
    expect(rpc).toHaveBeenLastCalledWith('ask_journey_flow_sending', {
      t: tenant,
      flow: flowId,
      klaviyo_flow: own,
      asked: 'live',
      actor
    })
    rpc.mockResolvedValueOnce({ data: false, error: null })
    expect(await ports.mark('off', own)).toBe(false)
    rpc.mockResolvedValueOnce({ data: null, error: { code: '42501' } } as never)
    expect(await ports.mark('off', own)).toBe(false)
  })

  it('reads Smart Sending as on until the owner turns it off', async () => {
    const db = (answer: object) =>
      ({
        from: (table: string) => {
          expect(table).toBe('journey_settings')
          const q = {
            select: () => q,
            eq: () => q,
            maybeSingle: async () => answer
          }
          return q
        }
      }) as never
    expect(
      await journeySettings(db({ data: null, error: null }), tenant)
    ).toEqual({ smartSending: true, textSmartSending: true })
    expect(
      await journeySettings(
        db({
          data: { smart_sending: false, text_smart_sending: true },
          error: null
        }),
        tenant
      )
    ).toEqual({ smartSending: false, textSmartSending: true })
    // The texts have their own (FLOW-115).
    expect(
      await journeySettings(
        db({
          data: { smart_sending: true, text_smart_sending: false },
          error: null
        }),
        tenant
      )
    ).toEqual({ smartSending: true, textSmartSending: false })
    // Not read: never a guess.
    expect(
      await journeySettings(db({ data: null, error: { code: 'x' } }), tenant)
    ).toBeNull()
  })
})

describe('a flow that starts from a list (FLOW-109)', () => {
  const welcome = (over: Partial<Flow> = {}): Flow => ({
    ...mine(),
    name: 'GROS · Welcome (1a2b3c4d)',
    metric: 'LstNews',
    ...over
  })
  const go = (a: ReturnType<typeof account>, list: string | null = 'LstNews') =>
    turn(a, record(), 'live', {
      flow: { ...built({ list }), kind: 'welcome', name: 'Welcome' }
    })

  it('is turned on when nothing else starts from its list', async () => {
    const a = account({
      flows: [welcome(), other({ metric: 'LstVip' })]
    })
    expect(await go(a)).toEqual({ state: 'live', changed: true })
    expect(
      a.sent.some((s) => s.path === '/api/lists/LstNews/flow-triggers')
    ).toBe(true)
  })

  it.each(['live', 'manual'] as const)(
    'stops when the same list starts a %s flow',
    async (status) => {
      const a = account({
        flows: [welcome(), other({ metric: 'LstNews', status })]
      })
      const result = await go(a)
      expect(result).toMatchObject({ state: 'refused' })
      expect((result as { note: string }).note).toContain(
        '“Abandoned cart (old)”'
      )
      expect(a.writes()).toEqual([])
    }
  )

  it.each([
    ['an event', [{ type: 'metric', id: 'MtrOrd' }]],
    [
      'two lists',
      [
        { type: 'list', id: 'LstNews' },
        { type: 'list', id: 'LstVip' }
      ]
    ]
  ])('is not turned on when it now starts from %s', async (_w, triggers) => {
    const a = account({ flows: [welcome({ triggers })] })
    const result = await go(a)
    expect(result).toMatchObject({ state: 'refused' })
    expect((result as { note: string }).note).toContain('no longer starts')
    expect(a.writes()).toEqual([])
  })
  it('is not turned on under another list than the owner chose', async () => {
    const a = account({ flows: [welcome({ metric: 'LstVip' })] })
    const result = await go(a)
    expect(result).toMatchObject({ state: 'refused' })
    expect((result as { note: string }).note).toContain('another list')
    expect(a.writes()).toEqual([])
  })

  it.each([
    ['no trigger at all', []],
    ['a trigger without its list', [{ type: 'list' }]]
  ])('says it could not read what starts it: %s', async (_w, triggers) => {
    const a = account({ flows: [welcome({ triggers })] })
    const result = await go(a)
    expect(result).toMatchObject({ state: 'refused' })
    expect((result as { note: string }).note).toContain('could not read')
    expect(a.writes()).toEqual([])
  })

  it('names Lists when the key may not read them', async () => {
    const a = account({
      flows: [welcome()],
      first: (s) =>
        s.path.startsWith('/api/lists/')
          ? { status: 403, headers: {}, body: '{"errors":[{}]}' }
          : null
    })
    expect((await go(a)) as { note: string }).toMatchObject({
      state: 'refused',
      note: expect.stringMatching(/read permission for Lists/)
    })
  })
})

describe('a flow that starts with an order (FLOW-110)', () => {
  const thanks: Flow = {
    ...mine(),
    name: 'GROS · Thank you (1a2b3c4d)',
    metric: 'MtrOrd',
    orders: ['equals', 1]
  }
  const go = (there: Partial<Flow>) => {
    const a = account({
      flows: [{ ...thanks }, other({ metric: 'MtrOrd', ...there })]
    })
    return turn(a, record(), 'live', {
      flow: { ...built(), kind: 'order', name: 'Thank you' }
    })
  }

  it('is turned on beside a live win back, and not beside a live thank you', async () => {
    expect(await go({ status: 'live', firstDay: 90 })).toEqual({
      state: 'live',
      changed: true
    })
    expect(await go({ status: 'live', firstDay: 1 })).toMatchObject({
      state: 'refused',
      note: expect.stringContaining('people would get both')
    })
    // Its steps cannot be read: never taken as harmless.
    expect(await go({ status: 'live' })).toMatchObject({
      state: 'refused',
      note: expect.stringContaining('“Abandoned cart (old)”')
    })
    expect(await go({ status: 'draft', firstDay: 1 })).toMatchObject({
      state: 'live'
    })
  })
})

describe('a flow for people who never agreed to marketing (FLOW-113)', () => {
  it('waits when Klaviyo says "too many" on the last look', async () => {
    let asked = 0
    const a = account({
      flows: [mine()],
      first: (s) =>
        s.path.startsWith('/api/flows/') && s.method === 'GET' && asked++ === 1
          ? {
              status: 429,
              headers: { 'retry-after': '1' },
              body: '{"errors":[{}]}'
            }
          : null
    })
    expect(await turn(a, record(), 'live')).toMatchObject({ state: 'live' })
  })

  it('is not turned on, and can still be turned off', async () => {
    const a = account({ flows: [{ ...mine(), agreed: false }] })
    expect(await turn(a, record(), 'live')).toMatchObject({
      state: 'refused',
      note: expect.stringContaining('only for people who agreed to marketing')
    })
    expect(a.sent.every((s) => s.method === 'GET')).toBe(true)
    expect(JSON.stringify(await turn(a, record(), 'live'))).not.toContain(
      'texts'
    )
    const on = account({
      flows: [{ ...mine(), agreed: false, status: 'live' }]
    })
    expect(await turn(on, record(), 'off')).toMatchObject({ state: 'off' })
  })
})

it('names the texts when the owner added an open one in Klaviyo (FLOW-115)', async () => {
  const a = account({ flows: [{ ...mine(), openText: true }] })
  expect(await turn(a, record(), 'live')).toMatchObject({
    state: 'refused',
    note: expect.stringContaining('not every text only for people who agreed')
  })
})

describe('a flow that would not stop for people who buy (FLOW-110)', () => {
  it.each([
    ['no filter at all', null],
    ['a filter on something else', 'MtrChk']
  ])('is not turned on: %s', async (_w, stop) => {
    const a = account({ flows: [{ ...mine(), stop }] })
    expect(await turn(a, record(), 'live')).toMatchObject({
      state: 'refused',
      note: expect.stringContaining('does not stop when someone places')
    })
    expect(a.writes()).toEqual([])
  })
})

describe('flows for customers who stayed away (FLOW-111)', () => {
  const go = async (
    kind: 'winback' | 'lasttry',
    there: Partial<Flow> | null,
    over: Partial<Flow> = {}
  ) => {
    const name = kind === 'winback' ? 'Win back' : 'Last try'
    const flows = [
      {
        ...mine(),
        name: `GROS · ${name} (1a2b3c4d)`,
        metric: 'MtrOrd',
        ...over
      },
      ...(there ? [other({ metric: 'MtrOrd', status: 'live', ...there })] : [])
    ]
    const a = account({ flows })
    const result = await turn(a, record(), 'live', {
      flow: { ...built(), kind, name }
    })
    return { ...result, writes: a.writes().length }
  }

  it('are turned on beside a flow for another time, and not beside their own', async () => {
    const live = { state: 'live', changed: true, writes: 1 }
    const both = {
      state: 'refused',
      note: expect.stringContaining('people would get both'),
      writes: 0
    }
    expect(await go('winback', { firstDay: 0 })).toEqual(live)
    expect(await go('winback', { firstDay: 180 })).toEqual(live)
    expect(await go('winback', { firstDay: 60 })).toEqual(both)
    expect(await go('lasttry', { firstDay: 90 })).toEqual(live)
    expect(await go('lasttry', { firstDay: 200 })).toEqual(both)
  })

  it('are not turned on beside a flow GROS cannot read', async () => {
    expect(await go('winback', {})).toMatchObject({
      state: 'refused',
      note: expect.stringContaining('“Abandoned cart (old)”'),
      writes: 0
    })
  })

  it('are not turned on when a new order no longer stops them', async () => {
    expect(await go('lasttry', null, { stop: null })).toMatchObject({
      state: 'refused',
      note: expect.stringContaining('does not stop when someone places'),
      writes: 0
    })
  })
})

describe('the flows for every other place (FLOW-114)', () => {
  const go = (
    kind: 'order' | 'second' | 'best' | 'firstproduct' | 'restock',
    over: Partial<Flow>,
    others: Flow[] = [],
    twoStores = false
  ) => {
    const { name, starts } = recipes[kind]
    const metric = { order: 'MtrOrd', backInStock: 'MtrBis' }[starts as 'order']
    const a = account({
      twoStores,
      flows: [
        {
          ...mine(),
          name: `GROS · ${name} (1a2b3c4d)`,
          metric: metric ?? 'LstNews',
          stop: null,
          ...over
        },
        ...others
      ]
    })
    return turn(a, record(), 'live', {
      flow: { ...built({ list: metric ? null : 'LstNews' }), kind, name }
    })
  }

  it('are turned on when they are still for the same orders', async () => {
    for (const [kind, orders] of [
      ['order', ['equals', 1]],
      ['second', ['equals', 2]],
      ['best', ['greater-than', 2]],
      // The owner asks for more: still only their best customers.
      ['best', ['greater-than', 4]],
      ['firstproduct', ['equals', 0]]
    ] as const)
      expect([kind, await go(kind, { orders: [...orders] })]).toEqual([
        kind,
        { state: 'live', changed: true }
      ])
  })

  it('are not turned on when that rule is gone or wider in Klaviyo', async () => {
    for (const [kind, orders, says] of [
      ['order', undefined, 'two thank yous'],
      ['second', ['greater-than', 1], 'two thank yous'],
      ['best', ['greater-than', 1], 'two thank yous'],
      ['firstproduct', undefined, 'People who bought'],
      ['firstproduct', ['less-than', 3], 'People who bought']
    ] as const)
      expect([
        kind,
        await go(kind, orders ? { orders: [...orders] } : {})
      ]).toEqual([
        kind,
        expect.objectContaining({
          state: 'refused',
          note: expect.stringContaining(says)
        })
      ])
  })

  it('stand beside a live thank you for other orders only', async () => {
    const live = (orders?: Flow['orders']) => [
      other({ metric: 'MtrOrd', firstDay: 0, ...(orders ? { orders } : {}) })
    ]
    const second = { orders: ['equals', 2] as [string, number] }
    expect(await go('second', second, live(['equals', 1]))).toMatchObject({
      state: 'live'
    })
    expect(await go('second', second, live())).toMatchObject({
      state: 'refused',
      note: expect.stringContaining('“Abandoned cart (old)”')
    })
  })

  it('trust a count only when both flows count the same orders', async () => {
    // One purchase can be order two here and order one there.
    const beside = (metric: string) =>
      go(
        'second',
        { orders: ['equals', 2] },
        [other({ metric, firstDay: 0, orders: ['equals', 1] })],
        true
      )
    expect(await beside('MtrOrd')).toMatchObject({ state: 'live' })
    expect(await beside('MtrOr2')).toMatchObject({ state: 'refused' })
  })

  it('back in stock is not turned on without its wait', async () => {
    expect(await go('restock', { restock: true })).toEqual({
      state: 'live',
      changed: true
    })
    expect(await go('restock', { firstDay: 0 })).toMatchObject({
      state: 'refused',
      note: expect.stringContaining('no longer waits')
    })
  })
})
