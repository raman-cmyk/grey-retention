import { beforeEach, describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({
  context: vi.fn(),
  view: vi.fn(),
  results: vi.fn(),
  ask: vi.fn(),
  rules: vi.fn(),
  save: vi.fn()
}))
vi.mock('server-only', () => ({}))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('next/navigation', () => ({ redirect: vi.fn() }))
vi.mock('@/features/auth/application/request-context', () => ({
  requireRequestContext: m.context
}))
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({}) }))
vi.mock('@/features/brand-rules/store', () => ({
  readOwnerRules: m.rules,
  readTurnedDown: async () => []
}))
vi.mock('../read', () => ({
  flowView: m.view,
  flowResults: m.results,
  forgetFlows: vi.fn()
}))
vi.mock('./store', () => ({
  readDraft: async () => ({ version: 1, changes: [] }),
  saveDraft: m.save
}))
vi.mock('./talk', async (original) => ({
  ...(await original<typeof import('./talk')>()),
  askAboutLiveFlow: m.ask
}))

import type { FlowDefinition } from '@/lib/providers/klaviyo/flow-definitions'
import { askLiveFlow } from './actions'

const flow = (status: FlowDefinition['status']): FlowDefinition => ({
  id: 'Flw1',
  name: 'Checkout',
  status,
  triggers: [],
  filters: [],
  entry: null,
  actions: new Map()
})
const metrics = [{ id: 'M1', name: 'Checkout Started', from: null }]
const say = (words: string) => {
  const form = new FormData()
  form.set('flow', 'Flw1')
  form.set('message', 'E1')
  form.set('words', words)
  form.set('turns', '[]')
  return askLiveFlow({}, form)
}
const numbers = { state: 'none', note: 'None yet.', updating: false, at: null }

describe('the chat of a running flow is given its numbers (GROS-SMART-004)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubEnv('AUTH_MODE', 'supabase')
    m.context.mockResolvedValue({ tenantId: 't1', tenantRole: 'owner' })
    m.rules.mockResolvedValue([])
    m.results.mockResolvedValue(numbers)
    m.view.mockResolvedValue({ state: 'ready', flow: flow('live'), metrics })
    m.ask.mockResolvedValue({
      reply: 'Email 2 is the weakest.',
      steps: [],
      email_label: null,
      email_edits: [],
      rule: null
    })
  })

  it('answers with them, and changes nothing', async () => {
    expect(await say('how is this flow doing?')).toEqual({
      reply: 'Email 2 is the weakest.'
    })
    // The days the flow's own page opens with.
    expect(m.results).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ tenantId: 't1' }),
      'Flw1',
      30
    )
    expect(m.ask).toHaveBeenCalledWith(
      expect.objectContaining({ facts: { metrics, results: numbers } })
    )
    expect(m.save).not.toHaveBeenCalled()
  })

  it('asks Klaviyo nothing about a flow that is off', async () => {
    m.view.mockResolvedValue({ state: 'ready', flow: flow('draft'), metrics })
    await say('how is this flow doing?')
    expect(m.results).not.toHaveBeenCalled()
    expect(m.ask).toHaveBeenCalledWith(
      expect.objectContaining({ facts: { metrics, results: null } })
    )
  })

  it('still answers when the numbers take too long', async () => {
    vi.useFakeTimers()
    m.results.mockReturnValue(new Promise(() => {}))
    const said = say('make it shorter')
    await vi.advanceTimersByTimeAsync(5_000)
    expect(await said).toMatchObject({ reply: expect.any(String) })
    expect(m.ask.mock.calls[0]![0].facts.results).toBeNull()
    vi.useRealTimers()
  })

  it('tells a teammate no numbers here: only the owner edits', async () => {
    m.context.mockResolvedValue({ tenantId: 't1', tenantRole: 'member' })
    expect(await say('how is it doing?')).toHaveProperty('error')
    expect(m.results).not.toHaveBeenCalled()
    expect(m.ask).not.toHaveBeenCalled()
  })
})
