import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor
} from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const mocks = vi.hoisted(() => ({
  context: vi.fn(),
  rpc: vi.fn(),
  from: vi.fn(),
  refresh: vi.fn(),
  talk: vi.fn(),
  looks: vi.fn(),
  pack: vi.fn(),
  live: vi.fn()
}))
vi.mock('@/lib/supabase/service', () => ({
  createServiceClient: () => ({
    from: () => ({
      select: () => ({
        eq: () => ({
          in: () =>
            Promise.resolve({
              data: [{ reference_id: id(201) }, { reference_id: id(202) }],
              error: null
            })
        })
      })
    })
  })
}))
vi.mock('@/features/admin-email-catalog/references', () => ({
  readCatalogLooks: mocks.looks,
  catalogOpen: vi.fn()
}))
vi.mock('./pack-store', () => ({ chosenPack: mocks.pack }))
vi.mock('@/features/popups/lists', () => ({ liveKlaviyoClient: mocks.live }))
vi.mock('@/features/auth/application/request-context', () => ({
  requireRequestContext: mocks.context
}))
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({ rpc: mocks.rpc, from: mocks.from })
}))
vi.mock('./talk', async (original) => ({
  ...(await original<typeof import('./talk')>()),
  talkAboutFlow: mocks.talk
}))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: mocks.refresh })
}))

import { askFlowChange, undoFlowChange } from './actions'
import type { BuiltEmail, BuiltFlow } from './built'
import { ChangePanel } from './change-panel'
import { said } from './flow-chat'
import { flowChangesOf, readFlowChanges } from './changes'
import { flowStepSchema } from './recipes'
import { flowStepBrief, keepsLeadArtwork } from './step'

const id = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const row = (
  n: number,
  state: 'open' | 'done' | 'undone',
  before: number | null = 1,
  job = id(1)
) => ({
  id: id(100 + n),
  campaign_id: job,
  words: `Change ${n}`,
  state,
  before_version: before
})
const email = (state: BuiltEmail['state'] = 'ready') =>
  ({ position: 1, job: id(1), state, waitHours: 1 }) as BuiltEmail
const second = { position: 2, job: id(2), state: 'ready', waitHours: 24 }
const flow = (over: Partial<BuiltFlow> = {}) =>
  ({
    id: id(9),
    kind: 'cart',
    emails: [email(), second],
    save: null,
    ...over
  }) as BuiltFlow
/** A change of time, or a message taken out (FLOW-118). */
const timed = (n: number, to: number | null, over: object = {}) => ({
  ...row(n, 'done', null, id(2)),
  what: to === null ? 'remove' : 'time',
  message: 'Email 2',
  from_minutes: 1440,
  to_minutes: to,
  ...over
})
/** The flow as the database gives it. */
const stored = {
  id: id(9),
  kind: 'cart',
  created_at: '2026-12-29T00:00:00Z',
  mine: true,
  texts: false,
  save: null,
  messages: [1, 24].map((wait_hours, i) => ({
    position: i + 1,
    wait_hours,
    channel: 'email',
    wait_minutes: 0,
    job: id(i + 1),
    status: 'awaiting_approval',
    working: false,
    revision: 1,
    problem: null,
    subject: 'Hello',
    preview: null,
    html: null
  }))
}
const step = flowStepSchema.parse({
  flow: id(9),
  kind: 'cart',
  position: 1,
  of: 2,
  waitHours: 1
})

/** What the database says to a command; the flow itself can be read. */
const answers = (answer: object) =>
  mocks.rpc
    .mockReset()
    .mockImplementation(async (name: string) =>
      name === 'journey_flows_built' ? { data: [stored], error: null } : answer
    )

beforeEach(() => {
  mocks.context.mockResolvedValue({ tenantId: id(7), tenantRole: 'owner' })
  answers({ data: null, error: null })
  mocks.talk.mockReset().mockResolvedValue(null)
  mocks.pack.mockReset().mockResolvedValue({ pack: null, designs: null })
  mocks.live.mockReset().mockResolvedValue({ error: 'fake' })
  mocks.looks.mockReset().mockResolvedValue(
    [201, 202, 203].map((n) => ({
      id: id(n),
      emailType: 'abandoned_cart',
      role: 'follow_up',
      quality: 5
    }))
  )
})
afterEach(cleanup)

describe('the changes of a flow email (FLOW-107)', () => {
  it('only the newest one that still counts can be undone, per email', () => {
    const undo = (rows: unknown[]) =>
      flowChangesOf(rows)
        .filter((c) => c.undo)
        .map((c) => c.words)
    expect(undo([row(1, 'done'), row(2, 'done'), row(3, 'undone')])).toEqual([
      'Change 2'
    ])
    expect(undo([row(1, 'done'), row(2, 'open', 1, id(2))])).toEqual([
      'Change 1',
      'Change 2'
    ])
    // The first design itself has nothing before it.
    expect(undo([row(1, 'done', null)])).toEqual([])
    expect(undo([row(1, 'open', null)])).toEqual(['Change 1'])
  })

  it('takes a time back apart from a design (FLOW-118)', () => {
    const changes = flowChangesOf([
      row(1, 'done', 1, id(2)),
      timed(2, 2880),
      timed(3, 4320),
      row(4, 'open', 1, id(2))
    ])
    expect(changes.filter((c) => c.undo).map((c) => c.words)).toEqual([
      'Change 3',
      'Change 4'
    ])
    expect(changes[1]!.time).toEqual({
      message: 'Email 2',
      from: 1440,
      to: 2880
    })
    expect(changes[0]!.time).toBeUndefined()
  })

  it('never gives a change of time to the one who writes the email', async () => {
    const asked: unknown[][] = []
    const query = {
      select: () => query,
      eq: (...by: unknown[]) => (asked.push(by), query),
      order: () => query,
      limit: async () => ({ data: [], error: null })
    }
    const db = { from: () => query } as never
    await readFlowChanges(db, id(7), { job: id(1) })
    expect(asked).toContainEqual(['what', 'design'])
    asked.length = 0
    await readFlowChanges(db, id(7), { flow: id(9) })
    expect(asked).not.toContainEqual(['what', 'design'])
  })

  it('says it could not read them, instead of none', async () => {
    const query = {
      select: () => query,
      eq: () => query,
      order: () => query,
      limit: async () => ({ data: null, error: { code: 'x' } })
    }
    expect(
      await readFlowChanges({ from: () => query } as never, id(7), {
        flow: id(9)
      })
    ).toBeNull()
  })

  it('tells Claude what to change now and what must stay', () => {
    const changes = flowChangesOf([
      row(1, 'done'),
      row(2, 'undone'),
      row(3, 'open')
    ])
    const lead = {
      id: 'p',
      title: 'Mat',
      url: 'https://a.example/p',
      price: ''
    }
    expect(flowStepBrief(step, lead as never, changes).changes).toEqual({
      asked: ['Change 3'],
      earlier: ['Change 1']
    })
    // The owner may have asked for a smaller picture.
    const reference = { leadArtwork: true }
    expect(keepsLeadArtwork(step, reference, changes)).toBe(false)
    expect(
      keepsLeadArtwork(step, reference, flowChangesOf([row(1, 'undone')]))
    ).toBe(true)
  })
})

const saved = (over: object = {}) =>
  ({
    state: 'saved',
    klaviyoFlow: 'Abc123',
    note: '',
    held: true,
    sending: null,
    asked: null,
    ...over
  }) as BuiltFlow['save']

describe('the panel', () => {
  const show = ({
    save = null,
    ...over
  }: Partial<Parameters<typeof ChangePanel>[0]> & {
    save?: BuiltFlow['save']
  } = {}) =>
    render(
      <ChangePanel
        flow={flow({ save })}
        email={email()}
        changes={[]}
        owner
        gone={false}
        request={id(50)}
        {...over}
      />
    )

  it('shows each request with where it stands, and never calls it done early', () => {
    show({
      email: email('waiting'),
      changes: flowChangesOf([
        row(1, 'done'),
        row(2, 'open', 2),
        row(3, 'open', 2, id(2))
      ])
    })
    expect(screen.getByText('Change 1')).toBeVisible()
    expect(screen.getAllByText('Done. The new design is saved.')).toHaveLength(
      1
    )
    expect(
      screen.getByText('Got it. Your Claude makes this change.')
    ).toBeVisible()
    // Another email's request is not shown here.
    expect(screen.queryByText('Change 3')).toBeNull()
    expect(screen.getAllByRole('button', { name: /^Undo/ })).toHaveLength(1)
    expect(
      screen.getByRole('link', { name: 'Make the change in Claude' })
    ).toHaveAttribute('href', expect.stringContaining(id(1)))
  })

  it('an idea fills the box for the owner to finish', () => {
    show()
    fireEvent.click(screen.getByRole('button', { name: 'Bigger photo' }))
    expect(screen.getByLabelText('Message GROS')).toHaveValue('Bigger photo')
  })

  it('an idea never throws away what the owner typed', () => {
    show()
    const box = screen.getByLabelText('Message GROS')
    fireEvent.change(box, { target: { value: 'Say hello first' } })
    fireEvent.click(screen.getByRole('button', { name: 'Shorter words' }))
    expect(box).toHaveValue('Say hello first\nShorter words')
  })

  it('shows a change of time beside every message, with what it was (FLOW-118)', () => {
    show({
      changes: flowChangesOf([
        timed(1, 2880),
        timed(2, null, { message: 'Text 1', campaign_id: id(3) })
      ])
    })
    expect(
      screen.getByText(
        'Done. Email 2 goes out after 2 days. Before: after 1 day.'
      )
    ).toBeVisible()
    expect(screen.getByText('Done. Text 1 is out of this flow.')).toBeVisible()
    expect(screen.getAllByRole('button', { name: /^Undo/ })).toHaveLength(2)
    expect(
      screen.queryByRole('link', { name: 'Make the change in Claude' })
    ).toBeNull()
  })

  it('says what was added, with the way to it and Undo (FLOW-121)', () => {
    const added = timed(1, 4320, {
      what: 'add',
      message: 'Text 1',
      campaign_id: id(3),
      from_minutes: null
    })
    const text = {
      position: 3,
      job: id(3),
      state: 'waiting',
      waitHours: 72,
      channel: 'text',
      added: true
    } as BuiltEmail
    const both = flow({ emails: [email(), second as BuiltEmail, text] })
    const panel = (open: BuiltEmail, emails = both) =>
      render(
        <ChangePanel
          flow={emails}
          email={open}
          changes={flowChangesOf([added])}
          owner
          gone={false}
          request={id(50)}
        />
      )
    panel(email())
    expect(
      screen.getByText(
        'Done. Text 1 is new in this flow. It goes out after 3 days, and your Claude makes it.'
      )
    ).toBeVisible()
    expect(screen.getByRole('link', { name: 'Open text 1' })).toHaveAttribute(
      'href',
      `/journey/built/${id(9)}?email=3`
    )
    expect(screen.getByRole('button', { name: /^Undo/ })).toBeVisible()
    cleanup()
    // Not to itself, and not once it was taken out since.
    panel(text)
    expect(screen.queryByRole('link', { name: 'Open text 1' })).toBeNull()
    cleanup()
    panel(email(), flow())
    expect(screen.queryByRole('link', { name: 'Open text 1' })).toBeNull()
  })

  it('offers one more email at a time that works', () => {
    show()
    expect(
      screen.getByRole('button', { name: 'Add an email after 2 days' })
    ).toBeVisible()
  })

  it('keeps the ideas of an email when only another one was moved', () => {
    show({ changes: flowChangesOf([timed(1, 2880)]) })
    expect(screen.getByRole('button', { name: 'Shorter words' })).toBeVisible()
  })

  it('offers a time that works, and to take the message out', () => {
    show()
    fireEvent.click(
      screen.getByRole('button', { name: 'Send it after 2 hours' })
    )
    expect(screen.getByLabelText('Message GROS')).toHaveValue(
      'Send it after 2 hours'
    )
    expect(
      screen.getByRole('button', { name: 'Remove this email' })
    ).toBeVisible()
    cleanup()
    // The only email stays.
    render(
      <ChangePanel
        flow={flow({ emails: [email()] })}
        email={email()}
        changes={[]}
        owner
        gone={false}
        request={id(50)}
      />
    )
    expect(screen.queryByRole('button', { name: /^Remove/ })).toBeNull()
  })

  it('shows an answer in the conversation, and gives back words it refused', async () => {
    said.clear()
    show()
    const box = screen.getByLabelText('Message GROS')
    const send = (words: string) => {
      fireEvent.change(box, { target: { value: words } })
      fireEvent.keyDown(box, { key: 'Enter' })
    }
    mocks.talk.mockResolvedValue({ kind: 'answer', reply: 'It is short.' })
    // Not even for a moment does the question stand there twice.
    let most = 0
    const watch = new MutationObserver(() => {
      most = Math.max(most, screen.queryAllByText('Is this too long?').length)
    })
    watch.observe(document.body, { childList: true, subtree: true })
    send('Is this too long?')
    expect(await screen.findByText('It is short.')).toBeVisible()
    await waitFor(() => expect(screen.queryByText(/is reading/)).toBeNull())
    watch.disconnect()
    expect(most).toBe(1)
    expect(screen.getByText('Is this too long?')).toBeVisible()
    expect(box).toHaveValue('')
    send('Send it on Monday')
    expect(await screen.findByText(/not a weekday/)).toBeVisible()
    expect(box).toHaveValue('Send it on Monday')
    // Still there after a look at another email.
    cleanup()
    show()
    expect(screen.getByText('It is short.')).toBeVisible()
    said.clear()
  })

  it('reads the page again when the owner is back from Claude', () => {
    show()
    document.dispatchEvent(new Event('visibilitychange'))
    expect(mocks.refresh).toHaveBeenCalledOnce()
  })

  it('leads to the edit page of a flow that is in Klaviyo', () => {
    const door = () => screen.queryByRole('link', { name: 'Edit this flow' })
    show({ save: saved() })
    expect(door()).toHaveAttribute('href', '/journey/Abc123/edit')
    // Not "tell me what to change" where nothing can be typed.
    expect(screen.queryByText(/tell me what to change/)).toBeNull()
    for (const over of [
      { save: saved(), owner: false },
      { save: saved(), gone: true },
      { save: saved(), archived: true },
      { save: saved({ state: 'saving' }) },
      { save: saved({ state: 'paused' }) },
      { save: saved({ state: 'paused', held: false }) },
      { save: saved({ state: 'failed', held: false }) },
      {}
    ]) {
      cleanup()
      show(over)
      expect(door()).toBeNull()
    }
  })

  it('says why there is no box', () => {
    const reason = (over: Parameters<typeof show>[0], words: RegExp) => {
      show({ changes: flowChangesOf([row(1, 'done')]), ...over })
      expect(screen.getByText(words)).toBeVisible()
      expect(screen.queryByRole('textbox')).toBeNull()
      expect(screen.queryByRole('button', { name: /^Undo/ })).toBeNull()
      cleanup()
    }
    reason({ owner: false }, /workspace owner/)
    reason({ save: saved() }, /Press Edit this flow/)
    // Klaviyo said it is gone: the record stays until the owner removes it.
    reason({ save: saved(), gone: true }, /gone from Klaviyo/)
    reason({ save: saved(), archived: true }, /Restore it there first/)
    reason({ save: saved({ state: 'paused' }) }, /stopped halfway/)
    reason({ save: saved(), changes: null }, /could not be read/)
    reason({ save: saved({ state: 'saving' }) }, /being saved/)
    reason({ email: email('designing') }, /Claude is working/)
    // A save that never reached Klaviyo leaves the flow free to change.
    for (const state of ['paused', 'failed']) {
      show({ save: saved({ state, held: false }) })
      expect(screen.getByLabelText('Message GROS')).toBeVisible()
      cleanup()
    }
    // A draft that shows can be talked about (FLOW-120).
    show({ email: { ...email('designing'), html: '<p>Hello</p>' } })
    expect(screen.getByLabelText('Message GROS')).toBeVisible()
    expect(screen.getByText(/changes once it is saved/)).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Bigger photo' })).toBeNull()
    cleanup()
    // The change was tried, and a check failed: never "Claude makes this".
    show({ email: email('look'), changes: flowChangesOf([row(1, 'open')]) })
    expect(screen.getByText(/is not finished yet/)).toBeVisible()
    expect(
      screen.getByRole('link', { name: 'Continue in Claude' })
    ).toHaveAttribute('href', expect.stringContaining(id(1)))
  })
})

describe('asking and undoing', () => {
  const form = (fields: Record<string, string>) => {
    const f = new FormData()
    for (const [k, v] of Object.entries(fields)) f.set(k, v)
    return f
  }
  const ask = (words = 'Bigger photo', seen = '[[1,60],[2,1440]]') =>
    askFlowChange(
      {},
      form({ request: id(50), flow: id(9), email: '1', seen, words })
    )
  const undo = () => undoFlowChange({}, form({ flow: id(9), change: id(101) }))

  it('keeps the owner’s words for this store', async () => {
    expect((await ask('  Bigger photo ')).message).toContain('Saved')
    expect(mocks.rpc).toHaveBeenCalledWith('ask_journey_flow_change', {
      t: id(7),
      request: id(50),
      flow: id(9),
      email: 1,
      words: 'Bigger photo'
    })
  })

  it('answers a question and changes nothing (FLOW-119)', async () => {
    mocks.talk.mockResolvedValue({ kind: 'answer', reply: 'It is short.' })
    expect(await ask('Is this too long?')).toEqual({ reply: 'It is short.' })
    expect(mocks.rpc.mock.calls.map(([name]) => name)).toEqual([
      'journey_flows_built'
    ])
  })

  it('gives Claude the whole wish after a yes, else the owner’s own words', async () => {
    mocks.talk.mockResolvedValue({
      kind: 'change',
      request: 'Make the first line shorter'
    })
    const words = () =>
      mocks.rpc.mock.calls.find(
        ([name]) => name === 'ask_journey_flow_change'
      )?.[1].words
    await ask('Shorter first line pls')
    expect(words()).toBe('Shorter first line pls')
    answers({ data: null, error: null })
    const turns = [{ who: 'gros', words: 'Shall I shorten the first line?' }]
    await askFlowChange(
      {},
      form({
        request: id(50),
        flow: id(9),
        email: '1',
        seen: '[[1,60],[2,1440]]',
        words: 'Yes',
        turns: JSON.stringify(turns)
      })
    )
    expect(mocks.talk).toHaveBeenLastCalledWith(
      id(7),
      expect.objectContaining({ id: id(9) }),
      1,
      'Yes',
      turns,
      { rules: [], turnedDown: [] }
    )
    expect(words()).toBe('Make the first line shorter')
  })

  it('never offers the owner a rule they turned down before (GROS-PRIV-002)', async () => {
    const [me, other] = [id(8), id(18)]
    mocks.context.mockResolvedValue({
      tenantId: id(7),
      userId: me,
      tenantRole: 'owner'
    })
    const declined = (rule: string, retired_by: string) => ({
      rule,
      retired_by,
      tenant_id: id(7),
      source: 'owner_rule',
      status: 'retired'
    })
    mocks.from.mockImplementation(() => {
      let found: Record<string, unknown>[] = [
        declined('Never name our supplier', me),
        declined('Never show prices', other)
      ]
      const query = {
        select: () => query,
        eq: (column: string, value: unknown) => {
          found = found.filter((r) => r[column] === value)
          return query
        },
        order: () => query,
        limit: async () => ({ data: found, error: null })
      }
      return query
    })
    const offered = async (rule: string) => {
      mocks.talk.mockResolvedValue({
        kind: 'answer',
        reply: 'Understood.',
        rule: {
          kind: 'dont',
          rule,
          words: [],
          because: 'said_always',
          quote: rule,
          earlier_quote: null
        }
      })
      return (await ask(rule)).rule?.rule
    }
    expect(await offered('Never name our supplier')).toBeUndefined()
    expect(mocks.talk.mock.lastCall!.at(-1)).toEqual({
      rules: [],
      turnedDown: ['Never name our supplier']
    })
    expect(await offered('Never use red')).toBe('Never use red')
    mocks.from.mockReset()
  })

  it('never hands a question or a bare yes to Claude when GROS cannot answer', async () => {
    mocks.rpc.mockClear()
    expect((await ask('Is this too long?')).error).toContain('nothing was')
    expect((await ask('why so long')).error).toContain('nothing was')
    expect(
      (
        await askFlowChange(
          {},
          form({
            request: id(50),
            flow: id(9),
            email: '1',
            seen: '[]',
            words: 'Yes please',
            turns: JSON.stringify([{ who: 'gros', words: 'Shorter?' }])
          })
        )
      ).error
    ).toContain('nothing was')
    expect(
      mocks.rpc.mock.calls.every(([name]) => name === 'journey_flows_built')
    ).toBe(true)
    // A plain wish still goes there.
    expect((await ask('Do it in blue')).message).toContain('Saved')
  })

  it('moves a message itself, from the flow the owner sees (FLOW-118)', async () => {
    expect(await ask('Send the second email after 2 days')).toEqual({
      message: 'Email 2 goes out after 2 days now.',
      note: 'Its words stay the same, so read them once more.'
    })
    expect(mocks.rpc).toHaveBeenLastCalledWith('time_journey_flow_message', {
      t: id(7),
      request: id(50),
      flow: id(9),
      message: 2,
      words: 'Send the second email after 2 days',
      seen: [
        [1, 60],
        [2, 1440]
      ],
      to_minutes: 2880
    })
    expect((await ask('Remove this email')).message).toBe(
      'Email 1 is out of this flow.'
    )
    expect(mocks.rpc).toHaveBeenLastCalledWith(
      'time_journey_flow_message',
      expect.objectContaining({ message: 1, to_minutes: null })
    )
  })

  it('adds a message itself, with a look of its own for an email (FLOW-121)', async () => {
    const words = 'Add an email after 4 hours about how Anna makes it'
    expect(await ask(words)).toEqual({
      message: 'Email 2 goes out after 4 hours.'
    })
    expect(mocks.rpc).toHaveBeenLastCalledWith('add_journey_flow_message', {
      t: id(7),
      request: id(50),
      flow: id(9),
      kind: 'email',
      words,
      seen: [
        [1, 60],
        [2, 1440]
      ],
      at_minutes: 240,
      about: 'how Anna makes it',
      // The two emails of the flow have the first two.
      reference: id(203)
    })
    expect(mocks.talk).not.toHaveBeenCalled()
    expect((await ask('Add a text after 1 day 2 hours')).message).toBe(
      'Text 1 goes out after 26 hours.'
    )
    expect(mocks.rpc).toHaveBeenLastCalledWith(
      'add_journey_flow_message',
      expect.objectContaining({ kind: 'text', about: null, reference: null })
    )
  })

  it('adds nothing that could not be sent', async () => {
    const no = async (words: string, why: string, seen?: string) => {
      mocks.rpc.mockClear()
      expect((await ask(words, seen)).error).toContain(why)
      expect(mocks.rpc.mock.calls.map(([name]) => name)).toEqual([
        'journey_flows_built'
      ])
    }
    await no('Add a text after 1 day', 'Email 2 goes out after 1 day already')
    await no('Add a text after 3 days', 'first 48 hours')
    await no('Add an email after 40 days', 'within 30 days')
    await no('Add an email', 'how long after the start')
    await no('Add an email after 2 days', 'changed since', '[[1,60]]')
    mocks.live.mockResolvedValue({
      client: { get: vi.fn().mockRejectedValue(new Error('no')) }
    })
    await no('Add a text after 2 hours', 'Or add an email.')
    mocks.looks.mockResolvedValue([])
    await no('Add an email after 2 days', 'no designs for this flow')
  })

  it('never moves or removes from an old page, where "the second" is another', async () => {
    const old = '[[1,60],[2,240],[3,1440]]'
    for (const words of ['Remove the second email', 'Remove the third email'])
      expect((await ask(words, old)).error).toContain('changed since')
    expect(
      mocks.rpc.mock.calls.every(([name]) => name === 'journey_flows_built')
    ).toBe(true)
    // Words for Claude are about the open email, which is the same one.
    expect((await ask('Bigger photo', old)).message).toContain('Saved')
  })

  it('says why a time cannot be, and changes nothing', async () => {
    const no = async (words: string, why: string) => {
      mocks.rpc.mockClear()
      expect((await ask(words)).error).toContain(why)
      expect(mocks.rpc.mock.calls.map(([name]) => name)).toEqual([
        'journey_flows_built'
      ])
    }
    await no('Send this email after 2 days', 'before Email 2')
    await no('Send this email after 1 hour', 'goes out after 1 hour already')
    await no('Send it on Monday', 'not a weekday')
    await no('Send email 2 after 40 days', 'within 30 days')
  })

  it('never guesses when the flow cannot be read', async () => {
    mocks.rpc.mockReset().mockResolvedValue({ data: null, error: {} })
    expect((await ask()).error).toContain('could not be read')
    expect(mocks.rpc).toHaveBeenCalledOnce()
  })

  it('answers about a draft Claude still works on, and changes nothing (FLOW-120)', async () => {
    const working = (html: string | null) =>
      mocks.rpc.mockReset().mockResolvedValue({
        data: [
          {
            ...stored,
            messages: [
              { ...stored.messages[0], status: 'claimed', working: true, html },
              stored.messages[1]
            ]
          }
        ],
        error: null
      })
    working('<p>Hello</p>')
    mocks.talk.mockResolvedValue({ kind: 'answer', reply: 'It is short.' })
    expect((await ask('Is this too long?')).reply).toBe('It is short.')
    mocks.talk.mockResolvedValue({ kind: 'change', request: 'Bigger photo' })
    expect((await ask()).error).toContain('still working')
    expect(mocks.rpc.mock.calls.map(([name]) => name)).toEqual([
      'journey_flows_built',
      'journey_flows_built'
    ])
    // Nothing to talk about yet: no AI for it.
    mocks.talk.mockClear()
    working(null)
    expect((await ask()).error).toContain('still working')
    expect(mocks.talk).not.toHaveBeenCalled()
  })

  it('refuses staff and empty words before the database', async () => {
    expect((await ask('   ')).error).toContain('Say what to change')
    mocks.context.mockResolvedValue({ tenantId: id(7), tenantRole: 'staff' })
    expect((await ask()).error).toContain('owner')
    expect((await undo()).error).toContain('owner')
    expect(mocks.rpc).not.toHaveBeenCalled()
  })

  it('says whether the old design is back or only the request is gone', async () => {
    answers({ data: true, error: null })
    expect((await undo()).message).toContain('as it was before')
    answers({ data: false, error: null })
    expect((await undo()).message).toContain('will not make this change')
  })

  it('says at once when the flow cannot be saved after an undo (FLOW-121)', async () => {
    const text = (position: number, wait_hours: number) => ({
      ...stored.messages[0]!,
      position,
      wait_hours,
      job: id(position),
      channel: 'text'
    })
    const [first, last] = stored.messages
    mocks.rpc.mockImplementation((name: string) =>
      Promise.resolve(
        name === 'journey_flows_built'
          ? {
              data: [
                {
                  ...stored,
                  messages: [first, text(3, 2), text(4, 6), last]
                }
              ],
              error: null
            }
          : { data: true, error: null }
      )
    )
    expect((await undo()).message).toMatch(
      /^Taken back\..*cannot be saved like this\..*only one text/
    )
  })

  it('says why the database refused', async () => {
    const no = (code: string, details?: string) =>
      answers({ data: null, error: { code, details } })
    no('PT409', 'working')
    expect((await ask()).error).toContain('Claude is working')
    no('PT409', 'klaviyo')
    expect((await undo()).error).toContain('in Klaviyo')
    no('PT409', 'first')
    expect((await undo()).error).toContain('first version')
    no('PT409', 'again')
    expect((await ask()).error).toContain('earlier words were saved')
    no('PT409', 'moved')
    expect((await ask('Remove this email')).error).toContain('changed since')
    no('PT409', 'order')
    expect((await undo()).error).toContain('Another message')
    no('PT409', 'last')
    expect((await ask('Remove this email')).error).toContain('one email')
    no('PT409', 'six')
    expect((await ask('Add an email after 2 days')).error).toContain(
      '6 messages at most'
    )
    no('PT409', 'full')
    expect((await ask()).error).toContain('too many times')
    no('23514')
    expect((await ask()).error).toContain('10 open changes')
    no('XX000')
    expect((await undo()).error).toContain('could not be taken back')
  })
})
