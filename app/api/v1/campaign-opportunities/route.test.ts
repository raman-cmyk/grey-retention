// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
vi.mock('server-only', () => ({}))
const m = vi.hoisted(() => ({
  ctx: vi.fn(),
  origin: vi.fn(),
  read: vi.fn(),
  refresh: vi.fn(),
  service: vi.fn(),
  after: vi.fn()
}))
vi.mock('@/features/auth/application/request-context', () => ({
  resolveRequestContext: m.ctx
}))
vi.mock('@/features/gros/request-origin', () => ({ sameGrosOrigin: m.origin }))
vi.mock('@/features/campaign-workspace/next-ideas-read', () => ({
  readNextIdeas: m.read
}))
vi.mock('@/features/audiences/insights-live', () => ({
  refreshCustomerInsights: m.refresh
}))
vi.mock('@/lib/supabase/service', () => ({ createServiceClient: m.service }))
vi.mock('next/server', async (load) => ({
  ...(await load<typeof import('next/server')>()),
  after: m.after
}))
import { POST } from './route'
const request = (refresh = false) =>
  new NextRequest('https://example.test/api/v1/campaign-opportunities', {
    method: 'POST',
    body: JSON.stringify({ refresh })
  })
beforeEach(() => {
  vi.clearAllMocks()
  m.origin.mockReturnValue(true)
  m.ctx.mockResolvedValue({
    kind: 'client',
    tenantId: 'session-tenant',
    tenantRole: 'owner'
  })
  m.service.mockReturnValue({})
  m.read.mockResolvedValue({ state: 'connect', ideas: [], refreshing: false })
})
describe('opportunity endpoint', () => {
  it('checks origin and authentication before reading customer data', async () => {
    m.origin.mockReturnValue(false)
    expect((await POST(request())).status).toBe(403)
    expect(m.ctx).not.toHaveBeenCalled()
    m.origin.mockReturnValue(true)
    m.ctx.mockResolvedValue(null)
    expect((await POST(request())).status).toBe(401)
    expect(m.read).not.toHaveBeenCalled()
  })
  it('uses the session tenant and never refreshes in a read-only request', async () => {
    const r = await POST(request())
    expect(r.status).toBe(200)
    expect(r.headers.get('cache-control')).toBe('no-store')
    expect(m.read).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId: 'session-tenant' })
    )
    expect(m.after).not.toHaveBeenCalled()
    expect(m.service).not.toHaveBeenCalled()
  })
  it('allows only the owner to request a leased refresh', async () => {
    m.ctx.mockResolvedValue({ kind: 'client', tenantRole: 'staff' })
    expect((await POST(request(true))).status).toBe(403)
    expect(m.after).not.toHaveBeenCalled()
    m.ctx.mockResolvedValue({
      kind: 'client',
      tenantRole: 'owner',
      tenantId: 'session-tenant'
    })
    expect((await POST(request(true))).status).toBe(202)
    expect(m.after).toHaveBeenCalledOnce()
  })
})
