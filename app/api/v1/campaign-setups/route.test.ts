// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
vi.mock('server-only', () => ({}))
const m = vi.hoisted(() => ({
  context: vi.fn(),
  origin: vi.fn(),
  client: vi.fn(),
  service: vi.fn(),
  request: vi.fn()
}))
vi.mock('@/features/auth/application/request-context', () => ({
  resolveRequestContext: m.context
}))
vi.mock('@/features/gros/request-origin', () => ({ sameGrosOrigin: m.origin }))
vi.mock('@/lib/supabase/server', () => ({ createClient: m.client }))
vi.mock('@/lib/supabase/service', () => ({ createServiceClient: m.service }))
vi.mock('@/features/campaign-workspace/setup-service', async (load) => ({
  ...(await load<
    typeof import('@/features/campaign-workspace/setup-service')
  >()),
  campaignSetupRequest: m.request
}))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
import { POST } from './route'
const req = (body = '{}') =>
  new NextRequest('https://example.test/api/v1/campaign-setups', {
    method: 'POST',
    body,
    headers: { origin: 'https://example.test' }
  })
beforeEach(() => {
  vi.clearAllMocks()
  m.origin.mockReturnValue(true)
  m.context.mockResolvedValue({ kind: 'client', tenantRole: 'owner' })
  m.client.mockResolvedValue({})
  m.request.mockResolvedValue({ setups: [] })
  vi.stubEnv('AUTH_MODE', 'supabase')
})
describe('campaign setup API boundary', () => {
  it('rejects cross-origin requests before reading authentication', async () => {
    m.origin.mockReturnValue(false)
    expect((await POST(req())).status).toBe(403)
    expect(m.context).not.toHaveBeenCalled()
  })
  it('requires sign-in and owner permission before reading or mutating', async () => {
    m.context.mockResolvedValue(null)
    expect((await POST(req())).status).toBe(401)
    m.context.mockResolvedValue({ kind: 'client', tenantRole: 'staff' })
    expect((await POST(req())).status).toBe(403)
    expect(m.request).not.toHaveBeenCalled()
  })
  it('rejects malformed and oversized JSON without a service call', async () => {
    expect((await POST(req('{'))).status).toBe(400)
    expect((await POST(req('a'.repeat(24001)))).status).toBe(413)
    expect(m.service).not.toHaveBeenCalled()
  })
  it('keeps private responses uncached and hides unexpected provider/database errors', async () => {
    const response = await POST(req())
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('no-store')
    m.request.mockRejectedValue(new Error('SECRET_PROVIDER_VALUE'))
    expect(JSON.stringify(await (await POST(req())).json())).not.toContain(
      'SECRET_PROVIDER_VALUE'
    )
  })
  it('answers with what is missing beside the reason', async () => {
    const { SetupFailure } =
      await import('@/features/campaign-workspace/setup-service')
    m.request.mockRejectedValue(
      new SetupFailure('Not connected', 409, 'klaviyo')
    )
    const response = await POST(req())
    expect(response.status).toBe(409)
    expect(await response.json()).toEqual({
      error: 'Not connected',
      need: 'klaviyo'
    })
  })
})
