import { beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
const mocks = vi.hoisted(() => ({
  context: { kind: 'client', tenantId: 'session-tenant' },
  read: vi.fn(),
  data: vi.fn(),
  chat: vi.fn()
}))
vi.mock('@/features/auth/application/request-context', () => ({
  requireRequestContext: vi.fn(async () => mocks.context)
}))
vi.mock('@/features/audiences/read-model', () => ({
  audiencesReadModel: mocks.read
}))
vi.mock('@/features/campaign-workspace/data', () => ({
  campaignPageData: mocks.data
}))
vi.mock('@/features/gros/read-model', () => ({ askReadModel: mocks.chat }))
vi.mock('@/features/campaign-workspace/screen', () => ({
  CampaignScreen: () => null
}))
import CampaignPage from '@/app/(gros)/plan/page'
const segment = {
  id: 'S1',
  name: 'Repeat customers',
  people: 12,
  active: true,
  starred: false
}
beforeEach(() => {
  mocks.data.mockResolvedValue({ today: '2026-12-10' })
  mocks.chat.mockResolvedValue({ kind: 'ready' })
  mocks.read.mockReset().mockResolvedValue({
    state: 'ready',
    sample: false,
    insights: {
      v: 1,
      empty: true,
      readAt: '2026-12-10T00:00:00Z',
      segments: [segment],
      lists: []
    }
  })
})
describe('campaign route audience resolution', () => {
  it('resolves recipients in the authenticated tenant, keeps their identity through a reference selection', async () => {
    const page = await CampaignPage({
      searchParams: Promise.resolve({
        mode: 'single',
        audience: 'segment:S1',
        reference: '00000000-0000-4000-8000-000000000001'
      })
    })
    expect(mocks.read).toHaveBeenCalledWith(mocks.context)
    expect(page.props.initial.audience).toMatchObject({
      name: segment.name,
      segmentId: 'S1',
      sample: false
    })
    expect(page.props.initial.reference).toBe(
      '00000000-0000-4000-8000-000000000001'
    )
    expect(page.props.audienceProblem).toBeUndefined()
  })
  it.each([
    'segment:other-tenant',
    'x'.repeat(161),
    ['segment:S1', 'segment:other']
  ])(
    'blocks missing or malformed selections instead of falling back (%j)',
    async (audience) => {
      const page = await CampaignPage({
        searchParams: Promise.resolve({ mode: 'single', audience })
      })
      expect(page.props.audienceProblem).toContain('no longer available')
      expect(page.props.initial.audience).toBeUndefined()
    }
  )
  it('blocks when customer data cannot be read, and does no extra audience read on normal campaigns', async () => {
    mocks.read.mockResolvedValue({ state: 'unavailable' })
    const page = await CampaignPage({
      searchParams: Promise.resolve({ mode: 'single', audience: 'segment:S1' })
    })
    expect(page.props.audienceProblem).toContain('no longer available')
    mocks.read.mockClear()
    await CampaignPage({ searchParams: Promise.resolve({ mode: 'single' }) })
    expect(mocks.read).not.toHaveBeenCalled()
  })
})
