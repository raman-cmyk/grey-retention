// @vitest-environment node
import { NextRequest } from 'next/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const m = vi.hoisted(() => ({
  context: vi.fn(),
  origin: vi.fn(),
  service: vi.fn(),
  start: vi.fn(),
  finish: vi.fn(),
  run: vi.fn()
}))
vi.mock('@/features/auth/application/request-context', () => ({
  resolveRequestContext: m.context
}))
vi.mock('@/features/gros/mcp-connection', () => ({ permittedOrigin: m.origin }))
vi.mock('@/lib/supabase/service', () => ({ createServiceClient: m.service }))
vi.mock('./sign-in', () => ({ startSignIn: m.start, finishSignIn: m.finish }))
vi.mock('./check', () => ({ runShopifyChecks: m.run }))
import { GET as connect } from '@/app/api/v1/shopify/connect/route'
import { GET as callback } from '@/app/api/v1/shopify/callback/route'
import { GET as check } from '@/app/api/internal/shopify/check/route'

const base = 'https://gros.example'
const ask = (path: string, headers: Record<string, string> = {}) =>
  new NextRequest(`${base}${path}`, { headers })
const notice = (response: Response) =>
  new URL(response.headers.get('location')!).searchParams.get('connection')

beforeEach(() => {
  vi.stubEnv('AUTH_MODE', 'supabase')
  vi.stubEnv('SHOPIFY_MODE', 'live')
  vi.stubEnv('SHOPIFY_SIGN_IN', 'on')
  vi.stubEnv('CRON_SECRET', 'c'.repeat(40))
  m.context.mockResolvedValue({
    kind: 'client',
    tenantId: 't',
    userId: 'u',
    tenantRole: 'owner'
  })
  m.origin.mockReturnValue(true)
  m.service.mockReturnValue({})
  m.start.mockResolvedValue({
    url: 'https://accounts.shopify.com/authorize?state=x',
    state: 'state-1'
  })
  m.finish.mockResolvedValue('shopify-connected')
  m.run.mockResolvedValue({ state: 'done', checked: 2, expired: 0, failed: 0 })
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
  vi.clearAllMocks()
})

describe('the sign-in routes', () => {
  it('sends the owner to Shopify with a cookie only the callback reads', async () => {
    const response = await connect(ask('/api/v1/shopify/connect'))
    expect(response.headers.get('location')).toContain('accounts.shopify.com')
    const cookie = response.headers.get('set-cookie')!
    expect(cookie).toContain('gros-shopify-state=state-1')
    expect(cookie).toContain('Path=/api/v1/shopify')
    expect(cookie).toMatch(/HttpOnly/i)
    expect(cookie).toMatch(/Secure/i)
    expect(m.start.mock.calls[0]![0]).toMatchObject({
      tenantId: 't',
      redirectUri: `${base}/api/v1/shopify/callback`
    })
  })
  it('starts for nobody else, from no other address, and not while it is off', async () => {
    m.context.mockResolvedValueOnce(null)
    expect(
      (await connect(ask('/api/v1/shopify/connect'))).headers.get('location')
    ).toBe(`${base}/login`)
    m.context.mockResolvedValueOnce({ kind: 'client', tenantRole: 'admin' })
    expect((await connect(ask('/api/v1/shopify/connect'))).status).toBe(403)
    m.origin.mockReturnValueOnce(false)
    expect((await connect(ask('/api/v1/shopify/connect'))).status).toBe(400)
    vi.stubEnv('SHOPIFY_SIGN_IN', '')
    expect(notice(await connect(ask('/api/v1/shopify/connect')))).toBe(
      'shopify-not-set-up'
    )
    expect(notice(await callback(ask('/api/v1/shopify/callback')))).toBe(
      'shopify-not-set-up'
    )
    expect(m.start).not.toHaveBeenCalled()
    expect(m.finish).not.toHaveBeenCalled()
  })
  it('finishes with the cookie’s state and always clears it', async () => {
    const response = await callback(
      ask('/api/v1/shopify/callback?state=state-1&code=abc&iss=i', {
        cookie: 'gros-shopify-state=state-1'
      })
    )
    expect(m.finish.mock.calls[0]![0]).toMatchObject({
      state: 'state-1',
      cookie: 'state-1',
      code: 'abc',
      issuer: 'i',
      cancelled: false
    })
    expect(notice(response)).toBe('shopify-connected')
    expect(response.headers.get('location')).not.toContain('abc')
    expect(response.headers.get('set-cookie')).toContain('Max-Age=0')
    m.context.mockResolvedValueOnce({ kind: 'client', tenantRole: 'staff' })
    expect(notice(await callback(ask('/api/v1/shopify/callback?code=x')))).toBe(
      'shopify-failed'
    )
  })
})

describe('the hourly route', () => {
  const signed = { authorization: `Bearer ${'c'.repeat(40)}` }
  it('runs only for the scheduled job and answers with counts', async () => {
    expect((await check(ask('/api/internal/shopify/check'))).status).toBe(401)
    expect(m.run).not.toHaveBeenCalled()
    const response = await check(ask('/api/internal/shopify/check', signed))
    expect(await response.json()).toEqual({
      state: 'done',
      checked: 2,
      expired: 0,
      failed: 0
    })
  })
  it('fails plainly, without the error’s words', async () => {
    m.run.mockRejectedValueOnce(new Error('a secret detail'))
    const response = await check(ask('/api/internal/shopify/check', signed))
    expect(response.status).toBe(500)
    expect(JSON.stringify(await response.json())).not.toContain('secret')
  })
})
