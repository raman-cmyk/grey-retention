import { beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
const mocks = vi.hoisted(() => ({
  context: vi.fn(),
  popup: vi.fn(),
  scan: vi.fn(),
  profile: vi.fn()
}))
vi.mock('@/features/auth/application/request-context', () => ({
  requireRequestContext: mocks.context
}))
vi.mock('./data', () => ({ readBrandPopup: mocks.popup }))
vi.mock('./conflicts-server', () => ({ checkPopupConflicts: mocks.scan }))
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => {
    const chain = {
      select: () => chain,
      eq: () => chain,
      maybeSingle: mocks.profile
    }
    return { from: () => chain }
  }
}))
import { checkOtherPopups } from './conflict-actions'
const id = '00000000-0000-4000-8000-000000000010'
beforeEach(() => {
  vi.clearAllMocks()
  mocks.context.mockResolvedValue({ tenantId: 'tenant', tenantRole: 'owner' })
  mocks.popup.mockResolvedValue({ popup: { klaviyo: { formId: 'Owned' } } })
  mocks.profile.mockResolvedValue({
    data: { domain: 'store.com' },
    error: null
  })
  mocks.scan.mockResolvedValue({ providers: [] })
})
describe('other popup scan authorization', () => {
  it('uses only the authenticated workspace and its saved domain and form', async () => {
    await checkOtherPopups(id)
    expect(mocks.popup).toHaveBeenCalledWith(expect.anything(), 'tenant', id)
    expect(mocks.scan).toHaveBeenCalledWith(
      expect.anything(),
      'tenant',
      'store.com',
      'Owned'
    )
  })
  it('refuses staff, invalid ids and inaccessible popups without scanning', async () => {
    mocks.context.mockResolvedValue({ tenantId: 'tenant', tenantRole: 'staff' })
    expect(await checkOtherPopups(id)).toHaveProperty('error')
    mocks.context.mockResolvedValue({ tenantId: 'tenant', tenantRole: 'owner' })
    expect(await checkOtherPopups('bad')).toHaveProperty('error')
    mocks.popup.mockResolvedValue(null)
    expect(await checkOtherPopups(id)).toHaveProperty('error')
    expect(mocks.scan).not.toHaveBeenCalled()
  })
})
