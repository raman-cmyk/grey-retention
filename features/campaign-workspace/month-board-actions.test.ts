import { beforeEach, expect, it, vi } from 'vitest'
import { calendarPlans } from './plan-approval'
import { maxPlanCampaigns } from './contracts'

const mocks = vi.hoisted(() => ({
  role: 'owner',
  rpc: vi.fn(),
  newest: [] as { id: string; evidence: object }[],
  search: vi.fn(),
  reference: vi.fn()
}))
vi.mock('server-only', () => ({}))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('@/features/auth/application/request-context', () => ({
  requireRequestContext: async () => ({
    tenantId: 'tenant',
    tenantRole: mocks.role
  })
}))
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => {
    const query: Record<string, unknown> = {}
    for (const method of ['select', 'eq', 'like', 'order'])
      query[method] = () => query
    query.limit = async () => ({ data: mocks.newest, error: null })
    return { rpc: mocks.rpc, from: () => query }
  }
}))
vi.mock('@/lib/supabase/service', () => ({ createServiceClient: () => null }))
vi.mock('./design-search', () => ({ searchLikeDesigns: mocks.search }))
vi.mock('./reference-layout', () => ({
  campaignOpeningReference: mocks.reference
}))
import { planDesigns, saveMonthPlan } from './month-board-actions'

const id = '10000000-0000-4000-8000-000000000001'
const other = '10000000-0000-4000-8000-000000000002'
const input = {
  chat: id,
  request: id,
  version: other,
  change: 'I moved “New sheets” to Feb 12.',
  approved: null as { month: string | null } | null,
  plan: {
    title: 'February',
    campaigns: [
      {
        date: '2027-02-12',
        title: 'New sheets',
        channel: 'email_design',
        goal: 'Show the sheets.',
        reference: null
      }
    ]
  }
}
beforeEach(() => {
  vi.clearAllMocks()
  mocks.role = 'owner'
  mocks.newest = [{ id: other, evidence: { source: 'gros_agent' } }]
  mocks.rpc.mockResolvedValue({ data: id, error: null })
})
const read = () =>
  calendarPlans(
    [
      {
        id: 'm',
        conversation_id: 'chat',
        actor_id: 'owner',
        body: mocks.rpc.mock.calls[0]![1].answer,
        evidence: { source: 'workspace_read' }
      }
    ],
    new Set(['owner'])
  )

it('keeps a change off the calendar while the plan waits', async () => {
  expect(await saveMonthPlan(input)).toEqual({ saved: true })
  expect(read().plans).toEqual([])
  expect(read().waiting).toHaveLength(1)
})
it('puts his own change of an approved plan on the calendar', async () => {
  await saveMonthPlan({ ...input, approved: { month: '2027-02' } })
  expect(read().plans).toHaveLength(1)
  expect(read().waiting).toEqual([])
})
it('saves nothing for a member, a bad plan or a refused chat', async () => {
  mocks.role = 'member'
  expect(await saveMonthPlan(input)).toHaveProperty('error')
  mocks.role = 'owner'
  expect(
    await saveMonthPlan({ ...input, plan: { title: 'x', campaigns: [] } })
  ).toHaveProperty('error')
  expect(mocks.rpc).not.toHaveBeenCalled()
  mocks.rpc.mockResolvedValue({ data: null, error: { code: '42501' } })
  expect(await saveMonthPlan(input)).toEqual({
    error: 'This plan is not available to you.'
  })
})
it('never writes over a plan that changed in the meantime', async () => {
  const seen = { id: other, evidence: {} }
  mocks.newest = [{ id, evidence: { source: 'gros_agent' } }, seen]
  expect(await saveMonthPlan(input)).toHaveProperty('error')
  expect(mocks.rpc).not.toHaveBeenCalled()
  // The same press again, after its answer was lost.
  mocks.newest = [{ id, evidence: { request: id } }, seen]
  expect(await saveMonthPlan(input)).toEqual({ saved: true })
})
it('gives every email another design while there are enough', async () => {
  const design = (x: string) => ({
    id: x,
    subject: x,
    html: '<p>x</p>',
    channel: 'email_design'
  })
  mocks.search.mockResolvedValue({
    items: [design(id), design(other)],
    error: null
  })
  const found = await planDesigns({
    items: [
      { key: '0', reference: null, words: 'sale' },
      { key: '1', reference: null, words: 'sale' }
    ],
    taken: []
  })
  expect(found).toMatchObject({
    designs: { '0': { id }, '1': { id: other } }
  })
})
it.each([20, maxPlanCampaigns])(
  'saves all %i emails and reads every design',
  async (count) => {
    const campaigns = Array.from({ length: count }, (_, i) => ({
      ...input.plan.campaigns[0]!,
      date: `2027-02-${String(i + 1).padStart(2, '0')}`,
      title: `Email ${i + 1}`
    }))
    expect(
      await saveMonthPlan({ ...input, plan: { ...input.plan, campaigns } })
    ).toEqual({ saved: true })
    expect(
      JSON.parse(mocks.rpc.mock.calls[0]![1].answer).campaignUi.campaigns
    ).toHaveLength(count)
    mocks.search.mockResolvedValue({ items: [], error: null })
    const found = await planDesigns({
      items: campaigns.map((_, i) => ({
        key: String(i),
        reference: null,
        words: 'sale'
      })),
      taken: Array.from({ length: count }, () => id)
    })
    expect(found).toHaveProperty('designs')
    if ('designs' in found)
      expect(Object.keys(found.designs)).toHaveLength(count)
    expect(mocks.search).toHaveBeenCalledTimes(count)
  }
)
it('keeps plan and design requests bounded', async () => {
  expect(
    await saveMonthPlan({
      ...input,
      plan: {
        ...input.plan,
        campaigns: Array.from(
          { length: maxPlanCampaigns + 1 },
          () => input.plan.campaigns[0]
        )
      }
    })
  ).toHaveProperty('error')
  expect(
    await planDesigns({
      items: Array.from({ length: maxPlanCampaigns + 1 }, (_, i) => ({
        key: String(i),
        reference: null,
        words: 'sale'
      })),
      taken: []
    })
  ).toHaveProperty('error')
  expect(mocks.rpc).not.toHaveBeenCalled()
  expect(mocks.search).not.toHaveBeenCalled()
})
it('says so when no design could be read', async () => {
  mocks.search.mockResolvedValue({ items: [], error: 'Down' })
  expect(
    await planDesigns({
      items: [{ key: '0', reference: null, words: 'sale' }],
      taken: []
    })
  ).toHaveProperty('error')
})
