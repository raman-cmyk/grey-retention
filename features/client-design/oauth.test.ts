// @vitest-environment node
import { createHash } from 'node:crypto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
vi.mock('server-only', () => ({}))
const m = vi.hoisted(() => ({
  session: vi.fn(),
  insert: vi.fn(),
  rpc: vi.fn()
}))
vi.mock('@/features/auth/application/request-context', () => ({
  resolveRequestContext: m.session
}))
vi.mock('@/lib/supabase/service', () => ({ createServiceClient: () => ({}) }))
vi.mock('./store', () => ({
  designDb: () => ({ from: () => ({ insert: m.insert }) }),
  designRpc: m.rpc
}))
import { authorizeClaude, exchangeClaude, oauthMetadata } from './oauth'

const origin = 'https://gros.example'
const callback = 'https://claude.ai/api/mcp/auth_callback'
const pkce = 'a'.repeat(43)
const challenge = createHash('sha256').update(pkce).digest('base64url')
const authorization = () =>
  new URLSearchParams({
    client_id: 'gros-claude',
    redirect_uri: callback,
    response_type: 'code',
    code_challenge: challenge,
    code_challenge_method: 'S256',
    state: 'unique-state',
    scope: 'design:work offline_access',
    resource: origin + '/api/mcp'
  })
beforeEach(() => {
  vi.resetAllMocks()
  vi.stubEnv('GROS_CLIENT_DESIGN_ORIGIN', origin)
  vi.stubEnv('AUTH_MODE', 'supabase')
  m.session.mockResolvedValue({
    kind: 'client',
    tenantRole: 'owner',
    tenantId: 'brand',
    userId: 'owner',
    tenantName: 'Test & Brand'
  })
  m.insert.mockResolvedValue({ error: null })
  m.rpc.mockResolvedValue(true)
})
const post = (
  path: string,
  input: URLSearchParams,
  headers?: Record<string, string>
) =>
  new NextRequest(origin + path, {
    method: 'POST',
    headers: {
      'content-type': 'application/x-www-form-urlencoded',
      origin,
      ...headers
    },
    body: input
  })

describe('scoped connector OAuth', () => {
  it('enforces the one registered OAuth redirect and client', async () => {
    const bad = authorization()
    bad.set('redirect_uri', 'https://foreign.example/callback')
    expect(
      (
        await authorizeClaude(
          new NextRequest(origin + '/api/client-design/authorize?' + bad)
        )
      ).status
    ).toBe(400)
    expect(m.insert).not.toHaveBeenCalled()
    expect(oauthMetadata(origin).code_challenge_methods_supported).toEqual([
      'S256'
    ])
  })
  it('requires a signed-in owner and explicit same-origin consent before issuing a code', async () => {
    const fields = authorization()
    const response = await authorizeClaude(
      new NextRequest(origin + '/api/client-design/authorize?' + fields)
    )
    const nonce = response.headers
      .get('set-cookie')
      ?.match(/gros-design-consent=([^;]+)/)?.[1]
    expect(nonce).toBeTruthy()
    expect(response.headers.get('referrer-policy')).toBe('same-origin')
    expect(response.headers.get('content-security-policy')).toContain(
      `form-action 'self' ${callback};`
    )
    expect(await response.text()).toContain('Test &amp; Brand')
    expect(m.insert).not.toHaveBeenCalled()
    fields.set('decision', 'approve')
    fields.set('nonce', nonce!)
    const crossOrigin = await authorizeClaude(
      post('/api/client-design/authorize', fields, {
        origin: 'https://foreign.example',
        cookie: `gros-design-consent=${nonce}`
      })
    )
    expect(crossOrigin.status).toBe(403)
    const refused = await authorizeClaude(
      post('/api/client-design/authorize', fields)
    )
    expect(refused.status).toBe(403)
    const accepted = await authorizeClaude(
      post('/api/client-design/authorize', fields, {
        cookie: `gros-design-consent=${nonce}`
      })
    )
    expect(accepted.status).toBe(303)
    expect(accepted.headers.get('referrer-policy')).toBe('no-referrer')
    const redirect = new URL(accepted.headers.get('location')!)
    expect(redirect.origin + redirect.pathname).toBe(callback)
    expect(redirect.searchParams.get('state')).toBe('unique-state')
    const code = redirect.searchParams.get('code')!
    expect(m.insert).toHaveBeenCalledExactlyOnceWith({
      tenant_id: 'brand',
      actor_id: 'owner',
      challenge,
      code_hash: createHash('sha256').update(code).digest('hex')
    })
  })
  it('exchanges a hashed grant with its PKCE challenge and returns scoped tokens', async () => {
    const input = new URLSearchParams({
      client_id: 'gros-claude',
      grant_type: 'authorization_code',
      code: 'b'.repeat(43),
      code_verifier: pkce,
      redirect_uri: callback
    })
    const result = await exchangeClaude(post('/api/client-design/token', input))
    expect(await result.json()).toMatchObject({
      token_type: 'Bearer',
      scope: 'design:work',
      expires_in: 3600
    })
    expect(m.rpc).toHaveBeenCalledWith(
      {},
      'exchange_client_design_grant',
      expect.objectContaining({
        p_kind: 'code',
        p_prior: createHash('sha256').update('b'.repeat(43)).digest('hex'),
        p_challenge: challenge
      })
    )
  })
})
