// @vitest-environment jsdom
import {
  cleanup,
  render,
  screen,
  waitFor,
  within
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const router = vi.hoisted(() => ({ replace: vi.fn(), refresh: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => router }))
vi.mock('server-only', () => ({}))
vi.mock('@/features/campaign-workspace/move-actions', () => ({
  moveCampaignAction: vi.fn(async () => ({ ok: true }))
}))
vi.mock('@/features/email-replica/campaign-modal', () => ({
  ReferenceCampaignModal: () => <div role="dialog">Editor</div>
}))

import type { Pilot } from './pilot'
import { AutopilotProvider, rememberAsked } from './provider'
import {
  AutopilotAsk,
  AutopilotComing,
  AutopilotOpening,
  AutopilotSwitch,
  PilotDone
} from './screen'
import type { AutopilotView, DraftView } from './view'

const draft: DraftView = {
  id: 'd1',
  title: 'The apron is back',
  channel: 'email_design',
  date: '2027-03-08',
  time: '10:00',
  subject: 'The apron is back',
  html: '<p>Apron</p>',
  text: null,
  audienceLabel: 'Engaged 90 days',
  referenceCampaign: 'd1',
  href: '/plan',
  notFinal: null,
  version: 'v1',
  canMove: true,
  canDelete: true,
  setup: null
}
const view = (more: Partial<AutopilotView> = {}): AutopilotView => ({
  state: 'reviewing',
  today: '2027-03-01',
  steps: [
    { label: 'Read your past emails', state: 'done', note: '4 read' },
    { label: 'Check your store', state: 'next', note: null }
  ],
  problem: null,
  status: null,
  busy: false,
  sendingOff: false,
  draft,
  waiting: 2,
  // He answered one, so he is going through them.
  answers: [
    {
      card: 'd0',
      title: 'First',
      answer: 'gros',
      wish: null,
      problem: null,
      used: false
    }
  ],
  upcoming: [],
  sent: [],
  ...more
})
const order = (more: Partial<Pilot>): Pilot => ({
  do: 'skip',
  id: 'd1',
  wish: null,
  date: null,
  ...more
})
let sent: { path: string; body: Record<string, unknown> }[] = []
const ops = () => sent.map((s) => s.body.op)
beforeEach(() => {
  sent = []
  sessionStorage.clear()
  router.refresh.mockClear()
  vi.stubGlobal(
    'fetch',
    vi.fn(async (path: string, init: { body: string }) => {
      const body = JSON.parse(init.body)
      sent.push({ path, body })
      return {
        ok: true,
        json: async () =>
          path.includes('campaign-delivery')
            ? { mode: { mode: 'autopilot', revision: 3 } }
            : { autopilot: view({ draft: null, waiting: 0 }) }
      }
    })
  )
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})
const reply = (pilot: Pilot, said: string, facing = true) =>
  render(
    <AutopilotProvider view={view()}>
      <PilotDone order={pilot} turn="t1" said={said} facing={facing} />
    </AutopilotProvider>
  )

describe('what he types in the chat', () => {
  it('does a safe order at once and says what was done', async () => {
    rememberAsked('t1', { facing: true, draft: 'd1', version: 'v1' })
    reply(order({ do: 'skip' }), 'skip this one')
    expect(await screen.findByText(/is not sent/)).toBeVisible()
    expect(sent[0]!.body).toMatchObject({ card: 'd1', choice: 'gros' })
  })
  it('sends on a plain yes, only in the version he saw', async () => {
    rememberAsked('t1', { facing: true, draft: 'd1', version: 'v0' })
    reply(order({ do: 'final' }), 'yes send it')
    expect(await screen.findByText(/goes out on/)).toBeVisible()
    expect(sent[0]!.body).toMatchObject({ choice: 'final', seen: 'v0' })
  })
  it('asks with one button when his words are not a plain yes', async () => {
    rememberAsked('t1', { facing: true, draft: 'd1', version: 'v1' })
    reply(order({ do: 'final' }), 'send it but change the title first')
    const yes = screen.getByRole('button', { name: 'Yes, send it' })
    expect(sent).toEqual([])
    await userEvent.click(yes)
    await waitFor(() => expect(sent[0]!.body.choice).toBe('final'))
  })
  it('never takes a yes for a draft he does not see', async () => {
    rememberAsked('t1', { facing: false, draft: null, version: null })
    reply(order({ do: 'final' }), 'perfect, send it', false)
    expect(screen.getByText(/Nothing is sent yet/)).toBeVisible()
    expect(screen.queryByRole('button')).toBeNull()
    cleanup()
    // Nor "take over" for a yes about something else: he gets a button.
    rememberAsked('t2', { facing: false, draft: null, version: null })
    render(
      <AutopilotProvider view={view()}>
        <PilotDone
          order={order({ do: 'finish', id: null })}
          turn="t2"
          said="perfect"
          facing={false}
        />
      </AutopilotProvider>
    )
    expect(screen.getByRole('button', { name: 'Yes, take over' })).toBeVisible()
    expect(sent).toEqual([])
  })
  it('keeps the draft he reads when the page brings another one first', async () => {
    const one = (v: AutopilotView) => (
      <AutopilotProvider view={v}>
        <ol>
          <AutopilotAsk />
        </ol>
      </AutopilotProvider>
    )
    const { rerender } = render(one(view()))
    rerender(one(view({ draft: { ...draft, id: 'd2', title: 'Another one' } })))
    expect(
      screen.getByRole('article', { name: 'The apron is back' })
    ).toBeVisible()
    await waitFor(() =>
      expect(sent[0]!.body).toMatchObject({ op: 'read', current: 'd1' })
    )
  })
  it('does nothing when an old chat or another tab shows the reply', () => {
    reply(order({ do: 'skip' }), 'skip this one')
    reply(order({ do: 'off', id: null }), 'stop')
    expect(sent).toEqual([])
  })
  it('never touches a draft that is not on his screen', async () => {
    rememberAsked('t1', { facing: true, draft: 'd1', version: 'v1' })
    reply(order({ do: 'skip', id: 'other' }), 'skip it')
    expect(await screen.findByRole('alert')).toHaveTextContent('not open')
    expect(sent).toEqual([])
  })
  it('opens the design when he wants a design changed', async () => {
    rememberAsked('t1', { facing: true, draft: 'd1', version: 'v1' })
    render(
      <AutopilotProvider view={view()}>
        <PilotDone
          order={order({ do: 'change', wish: 'shorter' })}
          turn="t1"
          said="make it shorter"
          facing
        />
        <ol>
          <AutopilotAsk />
        </ol>
      </AutopilotProvider>
    )
    expect(await screen.findByRole('dialog')).toBeVisible()
    expect(sent).toEqual([])
  })
})

describe('Autopilot in the chat', () => {
  it('has no Manual switch; turning off asks once and can be refused', async () => {
    render(
      <AutopilotProvider view={view()}>
        <AutopilotSwitch />
      </AutopilotProvider>
    )
    expect(screen.queryByText(/Manual/)).toBeNull()
    const off = () => screen.getByRole('button', { name: 'Turn off' })
    await userEvent.click(off())
    await userEvent.click(screen.getByRole('button', { name: 'Keep it on' }))
    expect(sent).toEqual([])
    await userEvent.click(off())
    await userEvent.click(off())
    await waitFor(() => expect(ops()).toEqual(['mode', 'setMode']))
    expect(sent[1]!.body).toMatchObject({ mode: 'manual', revision: 3 })
  })
  it('asks about one draft and lists what is coming', async () => {
    render(
      <AutopilotProvider
        view={view({
          upcoming: [
            {
              key: 'u1',
              title: 'Linen days',
              date: '2027-03-05',
              time: '10:00',
              format: 'Text',
              status: 'Planned',
              why: null,
              problem: null,
              href: null,
              stop: { item: 'u1' }
            }
          ]
        })}
      >
        <ol>
          <AutopilotOpening list />
          <AutopilotAsk />
        </ol>
      </AutopilotProvider>
    )
    const ask = screen.getByRole('article', { name: 'The apron is back' })
    expect(ask).toHaveTextContent('Shall I send it?')
    expect(within(ask).getByText('1 more')).toBeVisible()
    await userEvent.click(
      screen.getByRole('button', { name: 'Do not send Linen days' })
    )
    expect(sent[0]!.body).toMatchObject({ op: 'stop', item: 'u1' })
  })
  it('asks one time to take over, and opens the drafts only when he wants', async () => {
    const first = (
      <AutopilotProvider view={view({ answers: [] })}>
        <ol>
          <AutopilotOpening />
          <AutopilotAsk />
        </ol>
      </AutopilotProvider>
    )
    render(first)
    const steps = screen.getByRole('list', { name: 'How I run your campaigns' })
    expect(steps).toHaveTextContent('4 read')
    expect(screen.queryByText('Shall I send it?')).toBeNull()
    expect(screen.getByText(/Shall I take over/)).toHaveTextContent(
      'Your 2 old drafts are not sent.'
    )
    await userEvent.click(
      screen.getByRole('button', { name: 'Show me the drafts' })
    )
    const ask = screen.getByRole('article', { name: 'The apron is back' })
    expect(sent).toEqual([])
    // The last answer: GROS goes on without one more question.
    await userEvent.click(within(ask).getByRole('button', { name: 'Skip it' }))
    await waitFor(() => expect(ops()).toEqual(['answer', 'finish']))
  })
  it('takes over on a typed yes, and never sends an old draft for it', async () => {
    rememberAsked('t1', { facing: true, draft: null, version: null })
    render(
      <AutopilotProvider view={view({ answers: [] })}>
        <PilotDone
          order={order({ do: 'finish', id: null })}
          turn="t1"
          said="yes, take over"
          facing
        />
      </AutopilotProvider>
    )
    expect(await screen.findByText('I take it from here.')).toBeVisible()
    expect(ops()).toEqual(['finish'])
  })
  it('says what comes next and what is wrong, and keeps the list beside it', () => {
    const row = (key: string, more: object) => ({
      key,
      title: key,
      date: '2027-03-05',
      time: '17:00',
      format: 'Design' as const,
      status: 'Being made',
      why: null,
      problem: null,
      href: '/plan',
      stop: null,
      ...more
    })
    render(
      <AutopilotProvider
        view={view({
          state: 'running',
          draft: null,
          upcoming: [
            row('New Year', { problem: 'Its words did not pass the checks.' }),
            row('Peptides', { designing: true }),
            row('Honey', { designing: true })
          ]
        })}
      >
        <ol>
          <AutopilotOpening />
        </ol>
        <AutopilotComing />
      </AutopilotProvider>
    )
    expect(
      screen.getByRole('list', { name: 'I need you for' })
    ).toHaveTextContent('Its words did not pass the checks.')
    const list = screen.getByRole('region', { name: 'Coming up' })
    expect(within(list).getAllByRole('listitem')).toHaveLength(3)
    expect(list).toHaveTextContent('Needs you')
    expect(list).not.toHaveTextContent('designing')
  })
})

describe('after his own changes', () => {
  const show = (relook: AutopilotView['relook']) =>
    render(
      <AutopilotProvider
        view={view({ state: 'running', draft: null, waiting: 0, relook })}
      >
        <AutopilotOpening />
      </AutopilotProvider>
    )
  const moved = {
    kind: 'moved' as const,
    title: 'Winter sale',
    day: '2027-03-09',
    from: '2027-03-08'
  }
  it('says what gave way and what came instead', () => {
    show({
      changes: [moved],
      out: [
        {
          title: 'Cozy teas',
          day: '2027-03-09',
          reason: 'Same day as your campaign'
        }
      ],
      added: [{ title: 'New mugs', day: '2027-03-12' }]
    })
    expect(screen.getByText(/You moved “Winter sale”/)).toBeVisible()
    const list = screen.getByRole('list', { name: 'What I changed' })
    expect(within(list).getByText('Cozy teas')).toBeVisible()
    expect(within(list).getByText('New, Fri, Mar 12')).toBeVisible()
  })
  it('says so when the plan still fits', () => {
    show({ changes: [moved], out: [], added: [] })
    expect(screen.getByText(/My plan still fits/)).toBeVisible()
  })
})
