import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const mocks = vi.hoisted(() => ({
  context: vi.fn(),
  rpc: vi.fn(),
  refresh: vi.fn()
}))
vi.mock('@/features/auth/application/request-context', () => ({
  requireRequestContext: mocks.context
}))
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({ rpc: mocks.rpc })
}))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: mocks.refresh })
}))

import { askFlowChange, undoFlowChange } from './actions'
import type { BuiltEmail, BuiltFlow } from './built'
import { ChangePanel } from './change-panel'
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
  ({ position: 1, job: id(1), state }) as BuiltEmail
const step = flowStepSchema.parse({
  flow: id(9),
  kind: 'cart',
  position: 1,
  of: 2,
  waitHours: 1
})

beforeEach(() => {
  mocks.context.mockResolvedValue({ tenantId: id(7), tenantRole: 'owner' })
  mocks.rpc.mockReset().mockResolvedValue({ data: null, error: null })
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
  const show = (over: Partial<Parameters<typeof ChangePanel>[0]> = {}) =>
    render(
      <ChangePanel
        flow={id(9)}
        email={email()}
        changes={[]}
        owner
        save={null}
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
    expect(screen.getAllByText('New design saved')).toHaveLength(1)
    expect(screen.getByText('Waiting for your Claude')).toBeVisible()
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
    expect(screen.getByLabelText('Tell GROS what to change')).toHaveValue(
      'Bigger photo'
    )
  })

  it('an idea never throws away what the owner typed', () => {
    show()
    const box = screen.getByLabelText('Tell GROS what to change')
    fireEvent.change(box, { target: { value: 'Say hello first' } })
    fireEvent.click(screen.getByRole('button', { name: 'Shorter words' }))
    expect(box).toHaveValue('Say hello first\nShorter words')
  })

  it('reads the page again when the owner is back from Claude', () => {
    show()
    document.dispatchEvent(new Event('visibilitychange'))
    expect(mocks.refresh).toHaveBeenCalledOnce()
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
    reason({ save: saved() }, /change it in Klaviyo/)
    // Klaviyo said it is gone: the record stays until the owner removes it.
    reason({ save: saved({ held: false }), gone: true }, /gone from Klaviyo/)
    reason({ save: saved({ state: 'saving' }) }, /being saved/)
    reason({ email: email('designing') }, /Claude is working/)
  })
})

describe('asking and undoing', () => {
  const form = (fields: Record<string, string>) => {
    const f = new FormData()
    for (const [k, v] of Object.entries(fields)) f.set(k, v)
    return f
  }
  const ask = (words = 'Bigger photo') =>
    askFlowChange({}, form({ request: id(50), flow: id(9), email: '1', words }))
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

  it('refuses staff and empty words before the database', async () => {
    expect((await ask('   ')).error).toContain('Say what to change')
    mocks.context.mockResolvedValue({ tenantId: id(7), tenantRole: 'staff' })
    expect((await ask()).error).toContain('owner')
    expect((await undo()).error).toContain('owner')
    expect(mocks.rpc).not.toHaveBeenCalled()
  })

  it('says whether the old design is back or only the request is gone', async () => {
    mocks.rpc.mockResolvedValue({ data: true, error: null })
    expect((await undo()).message).toContain('as it was before')
    mocks.rpc.mockResolvedValue({ data: false, error: null })
    expect((await undo()).message).toContain('will not make this change')
  })

  it('says why the database refused', async () => {
    const no = (code: string, details?: string) =>
      mocks.rpc.mockResolvedValue({ data: null, error: { code, details } })
    no('PT409', 'working')
    expect((await ask()).error).toContain('Claude is working')
    no('PT409', 'klaviyo')
    expect((await undo()).error).toContain('in Klaviyo')
    no('PT409', 'first')
    expect((await undo()).error).toContain('first version')
    no('PT409', 'again')
    expect((await ask()).error).toContain('earlier words were saved')
    no('PT409', 'full')
    expect((await ask()).error).toContain('too many times')
    no('23514')
    expect((await ask()).error).toContain('10 open changes')
    no('XX000')
    expect((await undo()).error).toContain('could not be taken back')
  })
})
