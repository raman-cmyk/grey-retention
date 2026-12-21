// @vitest-environment node
import { it, expect, vi, beforeEach } from 'vitest'
vi.mock('server-only', () => ({}))
const mocks = vi.hoisted(() => ({
  agent: vi.fn(),
  measure: vi.fn(),
  budget: vi.fn()
}))
vi.mock('@/features/agents/runtime', () => ({ runAgent: mocks.agent }))
vi.mock('@/features/agents/supabase-stores', () => ({
  SupabaseMemoryStore: class {
    async promptEdit() {
      return null
    }
  },
  SupabaseRunLog: class {}
}))
vi.mock('./clone-native-metrics', () => ({
  measureNativeCloneSection: mocks.measure,
  readClonePrivateImage: vi.fn()
}))
vi.mock('./clone-agent-estimate', () => ({
  estimateCloneAgent: async () => ({ estimateMicro: 100 })
}))
vi.mock('./clone-design-budget', () => ({
  ensureCloneDesignBudget: mocks.budget
}))
import { runCloneReview } from './clone-review-runtime'
import { metric, review } from './clone-fixtures'
import type { FigmaJob } from './jobs'
const job = {
    id: '11111111-1111-4111-8111-111111111111',
    lease_token: '22222222-2222-4222-8222-222222222222',
    tenant_id: '33333333-3333-4333-8333-333333333333',
    consumer_id: '44444444-4444-4444-8444-444444444444'
  } as FigmaJob,
  input = {
    action: 'review-section',
    job: job.id,
    lease: job.lease_token,
    round: 0,
    mapRound: 0,
    copyRound: 0,
    sectionId: 's1'
  },
  store = {
    matching: async () => null,
    run: async (
      _key: unknown,
      _data: unknown,
      schema: { parse: (v: unknown) => unknown },
      execute: () => Promise<unknown>
    ) => schema.parse(await execute())
  } as never
beforeEach(() => {
  vi.clearAllMocks()
  mocks.budget.mockResolvedValue({ remainingMicro: 1000000 })
  const r = review('s1')
  mocks.agent.mockResolvedValue({ ok: true, provider: 'openai', output: r })
  mocks.measure.mockResolvedValue({
    proof: { distinctiveDetails: r.details.map((d) => d.detail) },
    metrics: { ...metric('s1'), detectionComplete: false },
    problems: [],
    reference: Buffer.from('source'),
    render: Buffer.from('native'),
    comparison: {
      sideBySide: Buffer.from('pair'),
      heatmap: Buffer.from('heat')
    }
  })
})
it('an independent visual PASS cannot override missing code evidence', async () => {
  const result = await runCloneReview({} as never, job, store, input)
  expect(result).toMatchObject({ pass: false })
  expect(mocks.agent).toHaveBeenCalledOnce()
})
it('refuses a same-family reviewer and pauses before dispatch when spending is blocked', async () => {
  mocks.agent.mockResolvedValueOnce({
    ok: true,
    provider: 'gemini',
    output: review('s1')
  })
  await expect(runCloneReview({} as never, job, store, input)).rejects.toThrow(
    'independent_family'
  )
  mocks.agent.mockClear()
  mocks.budget.mockRejectedValue(Error('clone_budget_paused'))
  await expect(runCloneReview({} as never, job, store, input)).rejects.toThrow(
    'clone_budget_paused'
  )
  expect(mocks.agent).not.toHaveBeenCalled()
})
