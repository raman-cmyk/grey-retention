// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const mocks = vi.hoisted(() => ({
  context: vi.fn(),
  client: vi.fn(),
  check: vi.fn(async () => ({ message: 'Checking.' })),
  revalidate: vi.fn()
}))
vi.mock('next/cache', () => ({ revalidatePath: mocks.revalidate }))
vi.mock('@/features/auth/application/request-context', () => ({
  requireRequestContext: mocks.context
}))
vi.mock('@/lib/supabase/server', () => ({ createClient: mocks.client }))
vi.mock('./check-now', () => ({ checkBrandNow: mocks.check }))
import { checkBrandNowAction } from './check-now-action'

describe('checkBrandNowAction', () => {
  afterEach(() => {
    vi.clearAllMocks()
    vi.unstubAllEnvs()
  })

  it('refuses staff before anything is read or started', async () => {
    mocks.context.mockResolvedValue({ tenantRole: 'staff', tenantId: 't1' })
    expect(await checkBrandNowAction()).toEqual({
      error: 'Only the workspace owner can check the brand again.'
    })
    expect(mocks.client).not.toHaveBeenCalled()
    expect(mocks.check).not.toHaveBeenCalled()
  })

  it('refuses the demo sign-in', async () => {
    vi.stubEnv('AUTH_MODE', 'demo')
    mocks.context.mockResolvedValue({ tenantRole: 'owner', tenantId: 't1' })
    mocks.client.mockResolvedValue({})
    expect((await checkBrandNowAction()).error).toMatch(/Sign in/)
    expect(mocks.check).not.toHaveBeenCalled()
  })

  it('starts the check for the owner in his own workspace', async () => {
    const db = {}
    mocks.context.mockResolvedValue({ tenantRole: 'owner', tenantId: 't1' })
    mocks.client.mockResolvedValue(db)
    expect(await checkBrandNowAction()).toEqual({ message: 'Checking.' })
    expect(mocks.check).toHaveBeenCalledWith(db, 't1')
    expect(mocks.revalidate).toHaveBeenCalledWith('/brand')
  })
})
