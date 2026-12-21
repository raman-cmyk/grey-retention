import { beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
const m = vi.hoisted(() => ({
  context: vi.fn(),
  client: vi.fn(),
  rpc: vi.fn()
}))
vi.mock('@/features/auth/application/request-context', () => ({
  requireRequestContext: m.context
}))
vi.mock('@/lib/supabase/server', () => ({ createClient: m.client }))
import { disconnectKlaviyoMcp } from './mcp-actions'
import { revalidatePath } from 'next/cache'
const tenant = '00000000-0000-4000-8000-000000000101'
beforeEach(() => {
  vi.clearAllMocks()
  m.context.mockResolvedValue({ tenantRole: 'owner', tenantId: tenant })
  m.client.mockResolvedValue({ rpc: m.rpc })
  m.rpc.mockResolvedValue({ data: null, error: null })
})
describe('MCP disconnect', () => {
  it('calls the owner-scoped command and refreshes Connections and chat', async () => {
    expect((await disconnectKlaviyoMcp()).message).toContain(
      'API connection is unchanged'
    )
    expect(m.rpc).toHaveBeenCalledExactlyOnceWith('disconnect_klaviyo_mcp', {
      t: tenant
    })
    expect(revalidatePath).toHaveBeenCalledWith('/settings')
    expect(revalidatePath).toHaveBeenCalledWith('/gros')
  })
  it.each(['admin', 'staff'])(
    'refuses %s before any credential operation',
    async (tenantRole) => {
      m.context.mockResolvedValue({ tenantRole, tenantId: tenant })
      expect((await disconnectKlaviyoMcp()).error).toContain('owner')
      expect(m.rpc).not.toHaveBeenCalled()
    }
  )
  it('does not claim success after a database refusal', async () => {
    m.rpc.mockResolvedValueOnce({ data: null, error: { code: '42501' } })
    expect((await disconnectKlaviyoMcp()).error).toBeTruthy()
    expect(revalidatePath).not.toHaveBeenCalled()
  })
})
