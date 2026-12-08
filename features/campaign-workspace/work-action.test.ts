// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  client: vi.fn(),
  rpc: vi.fn()
}))
vi.mock('@/features/auth/application/request-context', () => ({
  requireRequestContext: mocks.auth
}))
vi.mock('@/lib/supabase/server', () => ({ createClient: mocks.client }))
vi.mock('@/features/gros/work-worker', () => ({
  draftCreationEnabled: () => false
}))
import { campaignWork } from './work-action'
const id = '00000000-0000-4000-8000-000000000001'
beforeEach(() => {
  vi.clearAllMocks()
  mocks.auth.mockResolvedValue({
    tenantId: 'tenant-from-session',
    tenantRole: 'owner'
  })
  mocks.client.mockResolvedValue({ rpc: mocks.rpc })
})
describe('embedded draft authorization', () => {
  it('authenticates and validates before loading an arbitrary target', async () => {
    expect(await campaignWork('https://other.example')).toHaveProperty('error')
    expect(mocks.auth).toHaveBeenCalledWith('client')
    expect(mocks.rpc).not.toHaveBeenCalled()
  })
  it('scopes every read to the session tenant and fails closed on inaccessible work', async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { code: '42501' } })
    expect(await campaignWork(id)).toHaveProperty('error')
    expect(mocks.rpc).toHaveBeenCalledWith('gros_work_status', {
      t: 'tenant-from-session',
      work: id
    })
  })
  it('returns an honest signed-out state without a fallback draft', async () => {
    mocks.client.mockResolvedValue(null)
    expect(await campaignWork(id)).toEqual({
      error: 'Sign in again to read your draft.'
    })
  })
})
