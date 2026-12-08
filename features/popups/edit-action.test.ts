import { beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
const m = vi.hoisted(() => ({
  context: vi.fn(),
  db: vi.fn(),
  read: vi.fn(),
  setup: vi.fn(),
  run: vi.fn()
}))
vi.mock('@/features/auth/application/request-context', () => ({
  requireRequestContext: m.context
}))
vi.mock('@/lib/supabase/server', () => ({ createClient: m.db }))
vi.mock('@/features/ai/setup', () => ({
  aiSetup: m.setup,
  cappedAiEnv: vi.fn()
}))
vi.mock('@/features/agents/runtime', () => ({ runAgent: m.run }))
vi.mock('./data', () => ({ readBrandPopup: m.read, readBrandInputs: vi.fn() }))
import { editPopup } from './edit-action'

const id = '00000000-0000-4000-8000-000000000010'
const request = () => ({
  id,
  expected: 1,
  step: 'signup',
  request: 'Improve the headline',
  content: {}
})
beforeEach(() => {
  vi.clearAllMocks()
  m.context.mockResolvedValue({ tenantRole: 'owner', tenantId: id })
  m.db.mockResolvedValue({})
  m.read.mockResolvedValue({
    popup: { status: 'draft', revision: 1 },
    version: {}
  })
  m.setup.mockReturnValue({ ready: true, provider: 'fake' })
})
describe('popup AI authorization', () => {
  it('denies staff before any database or AI access', async () => {
    m.context.mockResolvedValue({ tenantRole: 'staff', tenantId: id })
    expect(await editPopup(request())).toHaveProperty('error')
    expect(m.db).not.toHaveBeenCalled()
    expect(m.run).not.toHaveBeenCalled()
  })
  it('reads the popup only under the authenticated tenant and denies missing resources', async () => {
    m.read.mockResolvedValue(null)
    expect(await editPopup(request())).toHaveProperty('error')
    expect(m.read).toHaveBeenCalledWith({}, id, id)
    expect(m.run).not.toHaveBeenCalled()
  })
  it('refuses stale and archived drafts before spending AI', async () => {
    m.read
      .mockResolvedValueOnce({
        popup: { revision: 2, status: 'draft' },
        version: {}
      })
      .mockResolvedValueOnce({
        popup: { revision: 1, status: 'archived' },
        version: {}
      })
    expect(await editPopup(request())).toHaveProperty('error')
    expect(await editPopup(request())).toHaveProperty('error')
    expect(m.run).not.toHaveBeenCalled()
  })
  it('refuses invalid input and does not present fake AI as a real edit', async () => {
    expect(
      await editPopup({ ...request(), request: 'x'.repeat(2001) })
    ).toHaveProperty('error')
    expect(m.read).not.toHaveBeenCalled()
    expect(await editPopup(request())).toMatchObject({
      error: expect.stringContaining('not connected')
    })
    expect(m.run).not.toHaveBeenCalled()
  })
})
