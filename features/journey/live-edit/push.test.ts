import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))

import {
  klaviyoClient,
  type KlaviyoResponse
} from '@/lib/providers/klaviyo/client'
import { readFlowDefinition } from '@/lib/providers/klaviyo/flow-definitions'
import type { LiveChange } from './draft'
import { emailEdit } from './email-edit'
import { pushesOf, type LivePush } from './store'
import {
  jobsBack,
  jobsOf,
  lockedWords,
  pushLiveFlow,
  type PushItem
} from './push'

type Raw = Record<string, unknown>
type Sent = { method: string; path: string; body: Raw | null }
const design = (words: string) =>
  `<html><body><table><tr><td><h1>${words}</h1><p>Hi {{ first_name }}</p><a href="https://shop.example/cart">Go</a><a href="{% unsubscribe_link %}">Unsubscribe</a></td></tr></table></body></html>`
const mail = (id: string, template: string, status = 'live') => ({
  id,
  type: 'send-email',
  links: { next: null as string | null },
  data: {
    status,
    message: {
      name: 'One',
      subject_line: 'Old subject',
      preview_text: 'Old preview',
      template_id: template,
      from_email: 'shop@shop.example',
      smart_sending_enabled: true
    }
  }
})

/** A made-up Klaviyo that keeps its flow, steps and templates. */
function account(first: (sent: Sent) => KlaviyoResponse | null = () => null) {
  const steps = new Map<string, Raw & { links: Raw; data: Raw }>()
  const add = (s: Raw & { id: string; links: Raw; data: Raw }) =>
    steps.set(s.id, s)
  const one = mail('A1', 'T1')
  one.links.next = 'W1'
  add(one)
  add({
    id: 'W1',
    type: 'time-delay',
    links: { next: 'X1' },
    data: { unit: 'days', value: 1, secondary_value: null, timezone: 'profile' }
  })
  const inner = { ...mail('M1', 'T2'), links: { next: null } }
  add({
    id: 'X1',
    type: 'ab-test',
    links: { next: null },
    data: {
      status: 'live',
      experiment_status: 'live',
      main_action: inner,
      current_experiment: {
        variations: [inner, { ...mail('V2', 'T3') }]
      }
    }
  })
  const templates = new Map([
    ['T1', design('First')],
    ['T2', design('Second')]
  ])
  const sent: Sent[] = []
  const json = (status: number, body: unknown): KlaviyoResponse => ({
    status,
    headers: {},
    body: JSON.stringify(body)
  })
  const step = (id: string, definition: unknown) =>
    json(200, { data: { type: 'flow-action', id, attributes: { definition } } })
  const client = klaviyoClient(`pk_${'a'.repeat(34)}`, {
    transport: async (request) => {
      const url = new URL(request.url)
      const it: Sent = {
        method: request.method ?? 'GET',
        path: url.pathname,
        body: request.body ? (JSON.parse(String(request.body)) as Raw) : null
      }
      sent.push(it)
      const early = first(it)
      if (early) return early
      const id = url.pathname.split('/').at(-1)!
      if (url.pathname.startsWith('/api/flows/'))
        return json(200, {
          data: {
            type: 'flow',
            id: 'Flw1',
            attributes: {
              name: 'Checkout',
              status: 'live',
              archived: false,
              definition: {
                triggers: [{ type: 'metric', id: 'Mtr1' }],
                entry_action_id: 'A1',
                actions: [...steps.values()]
              }
            }
          }
        })
      if (url.pathname.startsWith('/api/flow-actions/')) {
        const main = steps.get('X1')!.data.main_action as Raw & {
          id: string
          data: Raw
        }
        if (it.method === 'GET')
          return step(id, id === main.id ? main : steps.get(id))
        const data = it.body!.data as { attributes: { definition: Raw } }
        const next = data.attributes.definition as Raw & {
          id: string
          links: Raw
          data: Raw
        }
        if (id === main.id) steps.get('X1')!.data.main_action = next
        else steps.set(id, next)
        return step(id, next)
      }
      if (url.pathname.startsWith('/api/templates')) {
        if (it.method === 'POST') {
          const a = (it.body!.data as { attributes: { html: string } })
            .attributes
          const made = `N${templates.size}`
          templates.set(made, a.html)
          return json(201, { data: { type: 'template', id: made } })
        }
        return templates.has(id)
          ? json(200, {
              data: {
                type: 'template',
                id,
                attributes: { html: templates.get(id), text: null }
              }
            })
          : json(404, { errors: [] })
      }
      return json(404, { errors: [] })
    }
  })
  const writes = () => sent.filter((s) => s.method !== 'GET')
  return { client, steps, templates, sent, writes }
}

let n = 0
const change = (step: string, what: LiveChange['what']): LiveChange => ({
  id: `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`,
  ask: '00000000-0000-4000-8000-000000000001',
  words: 'do it',
  step,
  place: `Step ${step}`,
  label: what.kind,
  out: false,
  what
})
const headline = (template: string, from: string, to: string) => ({
  kind: 'email' as const,
  template,
  edits: [emailEdit.parse({ do: 'words', at: 0, from, to })]
})
const subject = (to: string, from = 'Old subject') => ({
  kind: 'subject' as const,
  from,
  to
})

async function run(
  it: ReturnType<typeof account>,
  changes: LiveChange[] | PushItem[],
  back = false,
  record = async () => true
) {
  const records: { state: string; items: PushItem[]; left: unknown }[] = []
  const flow = await readFlowDefinition(it.client, 'Flw1')
  const jobs = back
    ? jobsBack(changes as PushItem[])
    : jobsOf(flow, changes as LiveChange[])
  it.sent.length = 0
  const result = await pushLiveFlow({
    flowId: 'Flw1',
    jobs,
    leftOver: back
      ? null
      : (done) => (changes as LiveChange[]).filter((c) => !done.has(c.id)),
    client: it.client,
    ports: {
      record: async (state, items, left) => {
        records.push({ state, items: structuredClone(items), left })
        return record()
      }
    },
    moved: (place) => `${place} moved`
  })
  return { result, records }
}
const message = (it: ReturnType<typeof account>, id: string) =>
  it.steps.get(id)!.data.message as Raw

describe('pushing changes to a live flow', () => {
  beforeEach(() => vi.stubEnv('KLAVIYO_WRITE_LOCK', 'unlocked'))
  afterEach(() => vi.unstubAllEnvs())

  it('changes only what was asked, reads it back and keeps the old version', async () => {
    const it = account()
    const { result, records } = await run(it, [
      change('A1', subject('New subject')),
      change('A1', headline('T1', 'First', 'Still waiting')),
      change('A1', { kind: 'status', from: 'live', to: 'draft' }),
      change('W1', { kind: 'wait', from: 1440, to: 2880 })
    ])
    expect(result.state).toBe('done')
    expect(message(it, 'A1')).toMatchObject({
      name: 'One',
      subject_line: 'New subject',
      preview_text: 'Old preview',
      from_email: 'shop@shop.example',
      smart_sending_enabled: true
    })
    expect(it.steps.get('A1')).toMatchObject({
      links: { next: 'W1' },
      data: { status: 'draft' }
    })
    expect(it.steps.get('W1')!.data).toMatchObject({
      unit: 'days',
      value: 2,
      timezone: 'profile'
    })
    expect(it.templates.get(String(message(it, 'A1').template_id))).toBe(
      design('Still waiting')
    )
    // The store's own template is never written.
    expect(it.templates.get('T1')).toBe(design('First'))
    expect(it.writes().map((w) => `${w.method} ${w.path}`)).toEqual([
      'POST /api/templates',
      'PATCH /api/flow-actions/A1',
      'PATCH /api/flow-actions/W1'
    ])
    // What a step was is on record before it is changed.
    expect(records[0]).toMatchObject({
      state: 'pushing',
      items: [
        {
          step: 'A1',
          state: 'asked',
          before: {
            subject: 'Old subject',
            status: 'live',
            template: { id: 'T1', html: design('First') }
          }
        },
        { step: 'W1', state: 'waiting' }
      ]
    })
    expect(records.at(-1)).toMatchObject({ state: 'done', left: [] })
  })

  it('puts the old version back with the old template', async () => {
    const it = account()
    const before = structuredClone(it.steps)
    const { result } = await run(it, [
      change('A1', headline('T1', 'First', 'Still waiting')),
      change('A1', { kind: 'preview', from: 'Old preview', to: '' }),
      change('W1', { kind: 'wait', from: 1440, to: 90 })
    ])
    if (result.state !== 'done') throw new Error('not done')
    expect(message(it, 'A1').preview_text).toBe('')
    const back = await run(it, result.items, true)
    expect(back.result.state).toBe('done')
    expect(it.steps).toEqual(before)
    expect(it.writes().map((w) => w.path)).toEqual([
      '/api/flow-actions/W1',
      '/api/flow-actions/A1'
    ])
  })

  it('ends a running test with its main version before it changes the words', async () => {
    const it = account()
    const { result } = await run(it, [
      change('X1', subject('New subject')),
      change('X1', { kind: 'status', from: 'live', to: 'draft' })
    ])
    expect(result).toMatchObject({ state: 'done', items: [{ ended: true }] })
    const [end, words, status] = it.writes()
    expect(end).toMatchObject({
      path: '/api/flow-actions/X1',
      body: {
        data: {
          relationships: { 'winning-variation': { data: { id: 'M1' } } }
        }
      }
    })
    expect(words!.path).toBe('/api/flow-actions/M1')
    expect(status!.path).toBe('/api/flow-actions/X1')
    expect(it.steps.get('X1')!.data).toMatchObject({
      status: 'draft',
      experiment_status: 'completed',
      main_action: { data: { message: { subject_line: 'New subject' } } }
    })
  })

  it('leaves a running test alone when only on or off changes', async () => {
    const it = account()
    await run(it, [change('X1', { kind: 'status', from: 'live', to: 'draft' })])
    expect(it.writes()).toHaveLength(1)
    expect(it.steps.get('X1')!.data).toMatchObject({
      experiment_status: 'live',
      status: 'draft'
    })
  })

  it('writes nothing while the write lock is on', async () => {
    vi.stubEnv('KLAVIYO_WRITE_LOCK', 'locked')
    const it = account()
    const { result, records } = await run(it, [change('A1', subject('New'))])
    expect(result).toEqual({ state: 'refused', note: lockedWords })
    expect(it.sent).toEqual([])
    expect(records).toMatchObject([{ state: 'refused' }])
  })

  it('pushes only for the store whose key the lock is released for', async () => {
    vi.stubEnv('KLAVIYO_WRITE_LOCK', 'only:pk_00000:aaaa')
    const other = account()
    const no = await run(other, [change('A1', subject('New'))])
    expect(no.result).toEqual({ state: 'refused', note: lockedWords })
    expect(other.sent).toEqual([])
    vi.stubEnv('KLAVIYO_WRITE_LOCK', 'only:pk_aaaaa:aaaa')
    const yes = await run(account(), [change('A1', subject('New'))])
    expect(yes.result.state).not.toBe('refused')
  })

  it('changes nothing at all when one step is no longer what the owner saw', async () => {
    const it = account()
    const flow = await readFlowDefinition(it.client, 'Flw1')
    const jobs = jobsOf(flow, [
      change('A1', subject('New')),
      change('W1', { kind: 'wait', from: 1440, to: 2880 })
    ])
    it.steps.get('W1')!.data.value = 5
    const result = await pushLiveFlow({
      flowId: 'Flw1',
      jobs,
      leftOver: null,
      client: it.client,
      ports: { record: async () => true },
      moved: (place) => `${place} moved`
    })
    expect(result).toEqual({ state: 'refused', note: 'Step W1 moved' })
    expect(it.writes()).toEqual([])
  })

  it('never changes a step when the old version could not be kept', async () => {
    const it = account()
    const { result } = await run(
      it,
      [change('A1', subject('New'))],
      false,
      async () => false
    )
    expect(result.state).toBe('refused')
    expect(it.writes()).toEqual([])
  })

  it('stops at the first change Klaviyo refuses, and says what is there', async () => {
    const it = account((s) =>
      s.method === 'PATCH' && s.path.endsWith('W1')
        ? { status: 400, headers: {}, body: '{"errors":[]}' }
        : null
    )
    const wait = change('W1', { kind: 'wait', from: 1440, to: 2880 })
    const { result, records } = await run(it, [
      change('A1', subject('New')),
      wait
    ])
    expect(result).toMatchObject({
      state: 'partly',
      items: [{ state: 'done' }, { state: 'no' }]
    })
    expect(records.at(-1)!.left).toEqual([wait])
  })

  it('puts back a step whose push was cut off, but never over a newer edit', async () => {
    const it = account((s) =>
      s.method === 'PATCH' ? { status: 200, headers: {}, body: '{}' } : null
    )
    const { result } = await run(it, [change('A1', subject('New'))])
    if (result.state !== 'partly') throw new Error('not partly')
    const later = account()
    // Klaviyo did take it.
    message(later, 'A1').subject_line = 'New'
    expect((await run(later, result.items, true)).result.state).toBe('done')
    expect(message(later, 'A1').subject_line).toBe('Old subject')
    // It never did: the old one is there already.
    expect((await run(account(), result.items, true)).result.state).toBe('done')
    const edited = account()
    message(edited, 'A1').subject_line = 'By hand'
    expect((await run(edited, result.items, true)).result.state).toBe('refused')
    expect(edited.writes()).toEqual([])
  })

  it('reads a design by its message when Klaviyo does not give the template', async () => {
    const it = account((s) =>
      s.path === '/api/flow-messages/Msg1/template'
        ? {
            status: 200,
            headers: {},
            body: JSON.stringify({
              data: {
                type: 'template',
                id: 'Other1',
                attributes: {
                  editor_type: 'CODE',
                  html: design('First'),
                  text: null,
                  updated: '2026-12-29T10:00:00Z'
                }
              }
            })
          }
        : null
    )
    message(it, 'A1').id = 'Msg1'
    it.templates.delete('T1')
    const { result } = await run(it, [
      change('A1', headline('T1', 'First', 'Still waiting'))
    ])
    expect(result.state).toBe('done')
    expect(it.templates.get(String(message(it, 'A1').template_id))).toBe(
      design('Still waiting')
    )
  })

  it('leaves a design alone that was edited in Klaviyo after the push', async () => {
    const it = account()
    const { result } = await run(it, [
      change('A1', headline('T1', 'First', 'Still waiting'))
    ])
    if (result.state !== 'done') throw new Error('not done')
    it.templates.set(String(message(it, 'A1').template_id), design('By hand'))
    expect((await run(it, result.items, true)).result.state).toBe('refused')
  })

  it('reads a step again right before it changes it', async () => {
    let reads = 0
    const it = account((s) => {
      if (s.method === 'GET' && s.path.endsWith('W1') && ++reads === 2)
        it.steps.get('W1')!.data.timezone = 'account'
      return null
    })
    const { result } = await run(it, [
      change('W1', { kind: 'wait', from: 1440, to: 2880 })
    ])
    expect(result).toMatchObject({
      state: 'refused',
      note: expect.stringContaining('just now')
    })
    expect(it.writes()).toEqual([])
  })

  it('offers what is not yet back, the newest push first', () => {
    const item = (step: string, state: PushItem['state']): PushItem => ({
      step,
      place: step,
      labels: [],
      changes: [],
      before: {},
      after: {},
      state
    })
    const push = (over: Partial<LivePush>): LivePush => ({
      id: 'p1',
      kind: 'push',
      state: 'done',
      items: [item('A1', 'done'), item('W1', 'done')],
      note: '',
      restores: null,
      at: '',
      ...over
    })
    const first = push({})
    const half = push({
      id: 'r1',
      kind: 'restore',
      state: 'partly',
      restores: 'p1',
      items: [item('W1', 'done'), item('A1', 'no')]
    })
    expect(pushesOf([half, first])).toMatchObject({
      last: { id: 'r1' },
      back: { push: { id: 'p1' }, items: [{ step: 'A1' }] }
    })
    const whole = push({
      id: 'r2',
      kind: 'restore',
      restores: 'p1',
      items: [item('A1', 'done')]
    })
    expect(pushesOf([whole, half, first]).back).toBeNull()
  })

  it('counts a change whose answer got lost when Klaviyo shows it', async () => {
    const lost = account((s) => {
      if (s.method !== 'PATCH') return null
      const next = (s.body!.data as { attributes: { definition: Raw } })
        .attributes.definition
      lost.steps.set('A1', next as Raw & { links: Raw; data: Raw })
      return { status: 503, headers: {}, body: '' }
    })
    const { result } = await run(lost, [change('A1', subject('New'))])
    expect(result.state).toBe('done')
  })

  it('says it is not sure when Klaviyo took the change but does not show it', async () => {
    const it = account((s) =>
      s.method === 'PATCH' ? { status: 200, headers: {}, body: '{}' } : null
    )
    const { result } = await run(it, [change('A1', subject('New'))])
    expect(result).toMatchObject({
      state: 'partly',
      items: [{ state: 'asked' }]
    })
  })

  it('pushes the last wish for a field once, and nothing that stays the same', async () => {
    const it = account()
    const flow = await readFlowDefinition(it.client, 'Flw1')
    expect(
      jobsOf(flow, [
        change('A1', subject('One')),
        change('A1', subject('Two')),
        change('W1', { kind: 'wait', from: 1440, to: 2880 }),
        change('W1', { kind: 'wait', from: 1440, to: 1440 }),
        change('X1', subject('Stale', 'Another subject'))
      ])
    ).toMatchObject([{ step: 'A1', want: { subject: 'Two' } }])
  })
})
