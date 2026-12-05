// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
const m = vi.hoisted(() => ({ agent: vi.fn() }))
vi.mock('@/features/agents/runtime', () => ({ runAgent: m.agent }))
import { runGrosTurn } from './worker'
import { emptyCheckpoint } from './agent-contract'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
const id = '00000000-0000-4000-8000-000000000101'
const turn = {
  id,
  tenant: id,
  actor: id,
  chat: id,
  campaign: null,
  lease: id,
  question: 'Compare that with the previous month',
  history: [
    { role: 'user', body: 'Show repeat purchase revenue for November' }
  ],
  checkpoint: emptyCheckpoint()
}
const decision = (
  tools: unknown[] = [],
  message = 'Here is the comparison.'
) => ({
  ok: true,
  output: { message, tools, followUps: [], draft: null, actions: [] }
})
function database(claim: unknown = turn) {
  const rpc = vi.fn(async (name: string) => ({
    data: name === 'claim_gros_turn' ? claim : null,
    error: null
  }))
  const db = {
    rpc,
    from: () => ({
      select: () => ({
        eq: () => ({
          single: async () => ({
            data: { timezone: 'Asia/Kathmandu' },
            error: null
          })
        })
      })
    })
  }
  return { db: db as unknown as SupabaseClient<Database>, rpc }
}
beforeEach(() => vi.clearAllMocks())
describe('durable GROS investigation', () => {
  it('retains a slow model’s pending tools across a time slice without buying the same decision again', async () => {
    const tool = { name: 'workspace' as const, question: null, id: null }
    let clock = 0
    const first = database()
    m.agent.mockImplementationOnce(async () => {
      clock = 70000
      return decision([tool], 'Checking the brand')
    })
    const execute = vi.fn(async () => ({
      tool,
      label: 'Brand and workspace',
      data: { brand: 'Saved brand' }
    }))
    await runGrosTurn(first.db, id, {
      ai: vi.fn(),
      tools: { execute },
      now: () => clock
    })
    expect(execute).not.toHaveBeenCalled()
    const saves = first.rpc.mock.calls.filter(
      (c) => c[0] === 'save_gros_turn'
    ) as unknown as [string, Record<string, unknown>][]
    const saved = saves.at(-1)![1]
    expect(saved.release).toBe(true)
    expect(saved.checkpoint).toMatchObject({ steps: 1, pendingTools: [tool] })
    const resumed = database({ ...turn, checkpoint: saved.checkpoint })
    m.agent.mockResolvedValueOnce(decision())
    await runGrosTurn(resumed.db, id, {
      ai: vi.fn(),
      tools: { execute },
      now: () => 0
    })
    expect(execute).toHaveBeenCalledTimes(1)
    expect(m.agent).toHaveBeenCalledTimes(2)
    expect(m.agent.mock.calls[1]![1].checkpoint.pendingTools).toEqual([])
    expect(m.agent.mock.calls[1]![1].checkpoint.observations).toHaveLength(1)
  })
  it('uses follow-up context, checkpoints tool intent and persists the final sourced reply', async () => {
    const { db, rpc } = database()
    const tool = {
      name: 'analytics' as const,
      question: 'Compare October and November repeat purchase revenue',
      id: null
    }
    m.agent
      .mockResolvedValueOnce(decision([tool], 'Checking revenue'))
      .mockResolvedValueOnce(decision())
    const execute = vi.fn(async () => ({
      tool,
      label: 'Klaviyo analytics',
      data: { answer: 'A supported result' }
    }))
    await runGrosTurn(db, id, { ai: vi.fn(), tools: { execute } })
    expect(m.agent.mock.calls[0]![1].history).toEqual(turn.history)
    expect(m.agent.mock.calls[0]![1].timezone).toBe('Asia/Kathmandu')
    expect(m.agent.mock.calls[0]![0].reasoningEffort).toBe('none')
    expect(m.agent.mock.calls[1]![0].reasoningEffort).toBe('low')
    expect(execute).toHaveBeenCalledTimes(1)
    const saves = rpc.mock.calls.filter(
      (c) => c[0] === 'save_gros_turn'
    ) as unknown as [string, Record<string, unknown>][]
    expect(saves[0]?.[1].progress).toBe('Checking klaviyo analytics')
    expect(JSON.stringify(saves.at(-1)?.[1].answer)).toContain(
      'Here is the comparison.'
    )
    expect(JSON.stringify(saves.at(-1)?.[1].answer)).toContain(
      'Klaviyo analytics'
    )
  })
  it('does not dispatch any provider work when another worker owns the turn', async () => {
    const { db } = database(null)
    const execute = vi.fn()
    await runGrosTurn(db, id, { ai: vi.fn(), tools: { execute } })
    expect(m.agent).not.toHaveBeenCalled()
    expect(execute).not.toHaveBeenCalled()
  })
  it('does not repeat an analytics call whose previous outcome was lost', async () => {
    const tool = {
      name: 'analytics' as const,
      question: 'Orders in November',
      id: null
    }
    const checkpoint = {
      ...emptyCheckpoint(),
      steps: 1,
      analyticsCalls: 1,
      observations: [
        {
          tool,
          label: 'Klaviyo analytics',
          data: { error: 'Request outcome unknown' }
        }
      ]
    }
    const { db } = database({ ...turn, checkpoint })
    const execute = vi.fn()
    m.agent
      .mockResolvedValueOnce(decision([tool]))
      .mockResolvedValueOnce(
        decision([], 'The previous request could not be recovered.')
      )
    await runGrosTurn(db, id, { ai: vi.fn(), tools: { execute } })
    expect(execute).not.toHaveBeenCalled()
  })
  it('bounds metered native analytics questions within a turn', async () => {
    const tools = ['First question', 'Second question', 'Third question'].map(
      (question) => ({ name: 'analytics' as const, question, id: null })
    )
    const { db } = database()
    m.agent
      .mockResolvedValueOnce(decision(tools))
      .mockResolvedValueOnce(decision())
    const execute = vi.fn(async (tool) => ({
      tool,
      label: 'Klaviyo analytics',
      data: { answer: 'Result' }
    }))
    await runGrosTurn(db, id, { ai: vi.fn(), tools: { execute } })
    expect(execute).toHaveBeenCalledTimes(2)
  })
})
