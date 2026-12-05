// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
const m = vi.hoisted(() => ({ exchange: vi.fn(), client: vi.fn() }))
vi.mock('@/lib/providers/klaviyo/mcp', () => ({
  exchangeMcpToken: m.exchange,
  mcpResource: 'https://mcp.klaviyo.com',
  KlaviyoMcpClient: class {
    constructor(token: string) {
      m.client(token)
    }
  }
}))
import { connectedMcp } from '@/features/gros/mcp-connection'
const generation = '00000000-0000-4000-8000-000000000123'
beforeEach(() => {
  vi.clearAllMocks()
  m.exchange.mockResolvedValue({
    access_token: 'fresh-fixture-token',
    refresh_token: 'fresh-fixture-refresh',
    expires_in: 3600
  })
})
describe('MCP refresh authorization binding', () => {
  it('retains the authorization generation and revision when refreshing', async () => {
    const rpc = vi
      .fn()
      .mockResolvedValueOnce({
        data: {
          payload: {
            client_id: 'fixture-client',
            access_token: 'fixture-old',
            refresh_token: 'fixture-refresh',
            generation
          },
          account: 'CdrG01',
          revision: 3,
          refresh: true
        },
        error: null
      })
      .mockResolvedValueOnce({ data: null, error: null })
    expect(await connectedMcp({ rpc } as never, 'tenant')).not.toBeNull()
    expect(rpc).toHaveBeenLastCalledWith(
      'save_klaviyo_mcp_connection',
      expect.objectContaining({
        expected: 3,
        actor: null,
        payload: expect.objectContaining({
          generation,
          access_token: 'fresh-fixture-token'
        })
      })
    )
  })
  it('returns no client if a disconnect or reconnect invalidates the refresh', async () => {
    const rpc = vi
      .fn()
      .mockResolvedValueOnce({
        data: {
          payload: {
            client_id: 'fixture-client',
            access_token: 'fixture-old',
            refresh_token: 'fixture-refresh',
            generation
          },
          account: 'CdrG01',
          revision: 3,
          refresh: true
        },
        error: null
      })
      .mockResolvedValueOnce({ data: null, error: { code: '42501' } })
    expect(await connectedMcp({ rpc } as never, 'tenant')).toBeNull()
    expect(m.client).not.toHaveBeenCalled()
  })
})
