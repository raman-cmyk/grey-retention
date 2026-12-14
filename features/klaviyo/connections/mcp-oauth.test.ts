// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
vi.mock('server-only', () => ({}))
const m = vi.hoisted(() => ({
  context: vi.fn(),
  db: vi.fn(),
  rpc: vi.fn(),
  register: vi.fn(),
  exchange: vi.fn(),
  account: vi.fn(),
  identity: { klaviyo_account_id: 'CdrG01' } as unknown,
  connection: { mode: 'live', status: 'connected' } as unknown
}))
vi.mock('@/features/auth/application/request-context', () => ({
  resolveRequestContext: m.context
}))
vi.mock('@/lib/supabase/service', () => ({ createServiceClient: m.db }))
vi.mock('@/lib/providers/klaviyo/mcp', () => ({
  registerMcpClient: m.register,
  exchangeMcpToken: m.exchange,
  mcpIssuer: 'https://mcp.klaviyo.com',
  mcpResource: 'https://mcp.klaviyo.com',
  mcpAccountId: m.account,
  KlaviyoMcpClient: class {
    async call() {
      return {}
    }
  }
}))
import { GET as connect } from '@/app/api/v1/klaviyo-mcp/connect/route'
import { GET as callback } from '@/app/api/v1/klaviyo-mcp/callback/route'
import { mcpReturnUrl } from './mcp-state'
const origin = 'https://grey-retention-app.vercel.app'
const state = 'a'.repeat(43)
const generation = '00000000-0000-4000-8000-000000000123'
const session = {
  client_id: 'fixture-client',
  verifier: 'fixture-verifier',
  redirectUri: `${origin}/api/v1/klaviyo-mcp/callback`,
  account: 'CdrG01',
  generation,
  returnTo: 'connections'
}
function request(query: string, cookieState = state) {
  return new NextRequest(`${origin}/api/v1/klaviyo-mcp/callback?${query}`, {
    headers: {
      cookie: `gros-klaviyo-mcp-state=${cookieState}; gros-klaviyo-mcp-return=connections`
    }
  })
}
beforeEach(() => {
  vi.clearAllMocks()
  m.context.mockResolvedValue({
    kind: 'client',
    tenantRole: 'owner',
    tenantId: 'tenant',
    userId: 'owner'
  })
  m.identity = { klaviyo_account_id: 'CdrG01' }
  m.connection = { mode: 'live', status: 'connected' }
  const chain = (table: string) => ({
    select: () => chain(table),
    eq: () => chain(table),
    maybeSingle: async () => ({
      data: table === 'klaviyo_credentials' ? m.identity : m.connection,
      error: null
    })
  })
  m.db.mockReturnValue({ from: chain, rpc: m.rpc })
  m.rpc.mockImplementation(async (name) => ({
    data: name === 'consume_klaviyo_mcp_oauth' ? session : null,
    error: null
  }))
  m.register.mockResolvedValue({ client_id: 'fixture-client' })
  m.exchange.mockResolvedValue({
    access_token: 'fixture-token',
    refresh_token: 'fixture-refresh',
    expires_in: 3600
  })
  m.account.mockReturnValue('CdrG01')
})
describe('MCP authorization from Connections', () => {
  it('starts PKCE and protects its return context in the session and HTTP-only cookie', async () => {
    const result = await connect(
      new NextRequest(`${origin}/api/v1/klaviyo-mcp/connect?from=connections`)
    )
    const url = new URL(result.headers.get('location')!)
    expect(url.origin).toBe('https://mcp.klaviyo.com')
    expect(url.searchParams.get('code_challenge_method')).toBe('S256')
    expect(url.searchParams.get('code_challenge')).toHaveLength(43)
    expect(result.cookies.get('gros-klaviyo-mcp-return')?.value).toBe(
      'connections'
    )
    expect(result.headers.get('set-cookie')).toContain('HttpOnly')
    expect(m.rpc).toHaveBeenCalledWith(
      'begin_klaviyo_mcp_oauth',
      expect.objectContaining({
        payload: expect.objectContaining({
          returnTo: 'connections',
          account: 'CdrG01'
        })
      })
    )
  })
  it('saves only a matched account with the protected generation and returns to Connections', async () => {
    const result = await callback(request(`state=${state}&code=fixture`))
    expect(result.headers.get('location')).toBe(
      `${origin}/settings?connection=mcp-connected#connections`
    )
    expect(m.rpc).toHaveBeenCalledWith(
      'save_klaviyo_mcp_connection',
      expect.objectContaining({
        account: 'CdrG01',
        payload: expect.objectContaining({
          generation,
          access_token: 'fixture-token'
        })
      })
    )
    expect(result.headers.get('location')).not.toContain('fixture-token')
    expect(result.cookies.get('gros-klaviyo-mcp-state')?.value).toBe('')
  })
  it('handles cancellation without exchanging a code or replacing existing credentials', async () => {
    const result = await callback(request(`state=${state}&error=access_denied`))
    expect(result.headers.get('location')).toContain(
      'connection=mcp-cancelled#connections'
    )
    expect(m.exchange).not.toHaveBeenCalled()
    expect(m.rpc.mock.calls.map((c) => c[0])).toEqual([
      'consume_klaviyo_mcp_oauth'
    ])
  })
  it('refuses state tampering before consuming a protected session', async () => {
    await callback(request(`state=${state}&code=fixture`, 'b'.repeat(43)))
    expect(m.rpc).not.toHaveBeenCalled()
    expect(m.exchange).not.toHaveBeenCalled()
  })
  it('refuses a different account without saving it', async () => {
    m.account.mockReturnValueOnce('Other1')
    const result = await callback(request(`state=${state}&code=fixture`))
    expect(result.headers.get('location')).toContain('mcp-account-mismatch')
    expect(
      m.rpc.mock.calls.some((c) => c[0] === 'save_klaviyo_mcp_connection')
    ).toBe(false)
  })
  it.each(['admin', 'staff'])(
    'denies %s connection changes',
    async (tenantRole) => {
      m.context.mockResolvedValue({ kind: 'client', tenantRole })
      expect(
        (await connect(new NextRequest(`${origin}/api/v1/klaviyo-mcp/connect`)))
          .status
      ).toBe(403)
      await callback(request(`state=${state}&code=fixture`))
      expect(m.register).not.toHaveBeenCalled()
      expect(m.rpc).not.toHaveBeenCalled()
    }
  )
  it('requires a connected live API account before any registration', async () => {
    m.connection = { mode: 'sample', status: 'connected' }
    const result = await connect(
      new NextRequest(`${origin}/api/v1/klaviyo-mcp/connect?from=connections`)
    )
    expect(result.headers.get('location')).toContain(
      '/settings?connection=klaviyo-required#connections'
    )
    expect(m.register).not.toHaveBeenCalled()
  })
  it('never accepts a caller-supplied external return destination', () => {
    expect(
      mcpReturnUrl(origin, 'https://evil.example', 'mcp-failed').href
    ).toBe(`${origin}/gros?connection=mcp-failed`)
  })
})
