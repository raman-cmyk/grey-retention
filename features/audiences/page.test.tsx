// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
const m = vi.hoisted(() => ({
  read: vi.fn(),
  refresh: vi.fn(),
  service: {},
  context: { tenantId: 'session-tenant', tenantRole: 'owner' }
}))
vi.mock('@/features/auth/application/request-context', () => ({
  requireRequestContext: async () => m.context
}))
vi.mock('@/features/audiences/read-model', () => ({
  audiencesReadModel: m.read
}))
vi.mock('@/features/audiences/insights-live', () => ({
  readCustomerInsightsSoon: m.refresh
}))
vi.mock('@/lib/supabase/service', () => ({
  createServiceClient: () => m.service
}))
vi.mock('@/features/audiences/screen', () => ({
  AudiencesScreen: () => null,
  audienceTab: () => 'segments'
}))
import AudiencesPage from '@/app/(gros)/audiences/page'

beforeEach(() => vi.clearAllMocks())
describe('audience sync after opening the page', () => {
  it.each([
    { state: 'reading' },
    { state: 'ready', sample: false },
    { state: 'unavailable', retry: true }
  ])(
    'continues live sync for %j independently of global adapters',
    async (view) => {
      m.read.mockResolvedValue(view)
      const page = await AudiencesPage({ searchParams: Promise.resolve({}) })
      expect(m.refresh).toHaveBeenCalledWith(m.service, 'session-tenant')
      expect(page.props.view).toBe(view)
    }
  )
  it.each([
    { state: 'ready', sample: true },
    { state: 'not_connected' },
    { state: 'reconnect' },
    { state: 'unavailable', retry: false }
  ])('does not start a read for %j', async (view) => {
    m.read.mockResolvedValue(view)
    await AudiencesPage({ searchParams: Promise.resolve({}) })
    expect(m.refresh).not.toHaveBeenCalled()
  })
})
