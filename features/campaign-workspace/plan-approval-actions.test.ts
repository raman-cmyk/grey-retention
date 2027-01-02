import { beforeEach, expect, it, vi } from 'vitest'
import { packQuestion } from '@/features/gros/message-context'
import { openingContext } from './creation'
import { calendarPlans } from './plan-approval'
import { approvePlan } from './plan-approval-actions'
import { maxPlanCampaigns } from './contracts'

const mocks = vi.hoisted(() => ({
  role: 'owner',
  rpc: vi.fn(),
  questions: [] as { body: string }[]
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
    for (const method of ['select', 'eq', 'like']) query[method] = () => query
    query.limit = async () => ({ data: mocks.questions, error: null })
    return { rpc: mocks.rpc, from: () => query }
  }
}))
const id = '11111111-1111-4111-8111-111111111111'
const input = {
  chat: id,
  request: id,
  replaces: true,
  plan: {
    title: 'February',
    campaigns: [
      {
        title: 'Balm',
        date: '2027-02-04',
        channel: 'email_design',
        goal: 'Sell',
        reference: null
      }
    ]
  }
}
beforeEach(() => {
  vi.clearAllMocks()
  mocks.role = 'owner'
  mocks.questions = []
  mocks.rpc.mockResolvedValue({ data: id, error: null })
})
it('replaces a month only from a chat of Plan my month', async () => {
  await approvePlan(input)
  expect(JSON.parse(mocks.rpc.mock.calls[0]![1].answer).approved).toEqual({
    month: null
  })
  mocks.questions = [
    {
      body: packQuestion(
        'Plan it',
        openingContext({ mode: 'month', date: '2027-01-01' })
      )
    }
  ]
  await approvePlan(input)
  expect(JSON.parse(mocks.rpc.mock.calls[1]![1].answer).approved).toEqual({
    month: '2027-02'
  })
})
it('saves an approval in the chat that the calendar reads', async () => {
  expect(await approvePlan(input)).toEqual({ approved: true })
  const [name, args] = mocks.rpc.mock.calls[0]!
  expect(name).toBe('save_gros_read_reply')
  expect(args).toMatchObject({ t: 'tenant', chat: id, request: id })
  expect(
    calendarPlans(
      [
        {
          id: 'm',
          conversation_id: id,
          body: args.answer,
          actor_id: 'owner',
          evidence: { source: 'workspace_read' }
        }
      ],
      new Set(['owner'])
    ).plans[0]!.campaigns
  ).toHaveLength(1)
})
it('refuses a member, a wrong plan and a chat that is not his', async () => {
  expect(await approvePlan({ ...input, chat: 'chat' })).toHaveProperty('error')
  mocks.role = 'member'
  expect(await approvePlan(input)).toHaveProperty('error')
  expect(mocks.rpc).not.toHaveBeenCalled()
  mocks.role = 'owner'
  mocks.rpc.mockResolvedValue({ data: null, error: { code: '42501' } })
  expect(await approvePlan(input)).toEqual({
    error: 'This plan is not available to you.'
  })
})
it.each([20, maxPlanCampaigns])(
  'approves every email of a %i-email plan',
  async (count) => {
    const campaigns = Array.from({ length: count }, (_, i) => ({
      ...input.plan.campaigns[0]!,
      title: `Email ${i + 1}`,
      date: `2027-02-${String(i + 1).padStart(2, '0')}`,
      products: ['Linen sheets'],
      audience: 'Engaged 90 days',
      offer: 'WINTER10',
      kind: 'sales'
    }))
    expect(
      await approvePlan({ ...input, plan: { ...input.plan, campaigns } })
    ).toEqual({ approved: true })
    const answer = mocks.rpc.mock.calls[0]![1].answer
    expect(answer.length).toBeLessThanOrEqual(7900)
    expect(JSON.parse(answer).campaignUi.campaigns).toHaveLength(count)
  }
)
it('does not send an oversized plan to durable storage', async () => {
  const campaigns = Array.from({ length: maxPlanCampaigns }, (_, i) => ({
    ...input.plan.campaigns[0]!,
    date: `2027-02-${String(i + 1).padStart(2, '0')}`,
    title: '"'.repeat(80),
    audience: '"'.repeat(120),
    offer: '"'.repeat(60)
  }))
  expect(
    await approvePlan({ ...input, plan: { ...input.plan, campaigns } })
  ).toEqual({ error: 'This plan is too long to save.' })
  expect(mocks.rpc).not.toHaveBeenCalled()
})
