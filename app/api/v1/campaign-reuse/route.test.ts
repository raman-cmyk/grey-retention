// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
vi.mock('server-only', () => ({}))
const m = vi.hoisted(() => ({
  context: vi.fn(),
  origin: vi.fn(),
  reuse: vi.fn(),
  sentTo: vi.fn(),
  source: vi.fn()
}))
vi.mock('@/features/auth/application/request-context', () => ({
  resolveRequestContext: m.context
}))
vi.mock('@/features/gros/request-origin', () => ({ sameGrosOrigin: m.origin }))
vi.mock('@/lib/supabase/service', () => ({ createServiceClient: () => ({}) }))
vi.mock('@/features/results/live', () => ({ resultsSourceFor: m.source }))
vi.mock('@/features/campaign-workspace/reuse-service', async (load) => ({
  ...(await load<
    typeof import('@/features/campaign-workspace/reuse-service')
  >()),
  reuseCampaign: m.reuse,
  sentTo: m.sentTo
}))
import { GET, POST } from './route'
const url = 'https://example.test/api/v1/campaign-reuse'
const post = (body = '{}') =>
  POST(new NextRequest(url, { method: 'POST', body }))
const get = (campaign: string) =>
  GET(new NextRequest(`${url}?campaign=${encodeURIComponent(campaign)}`))
const owner = { kind: 'client', tenantRole: 'owner', tenantId: 'mine' }
beforeEach(() => {
  vi.clearAllMocks()
  m.origin.mockReturnValue(true)
  m.context.mockResolvedValue(owner)
  m.source.mockResolvedValue({ kind: 'live', client: {} })
  m.sentTo.mockResolvedValue(['SEG90'])
  m.reuse.mockResolvedValue({ state: 'scheduled', url: null })
  vi.stubEnv('AUTH_MODE', 'supabase')
})
describe('Use again API boundary', () => {
  it('schedules only for a signed-in owner on our own site', async () => {
    m.origin.mockReturnValue(false)
    expect((await post()).status).toBe(403)
    m.origin.mockReturnValue(true)
    m.context.mockResolvedValue(null)
    expect((await post()).status).toBe(401)
    expect((await get('CMP')).status).toBe(401)
    m.context.mockResolvedValue({ ...owner, tenantRole: 'staff' })
    expect((await post()).status).toBe(403)
    expect(m.reuse).not.toHaveBeenCalled()
    expect(m.source).not.toHaveBeenCalled()
  })
  it('takes the workspace from the session, never from the request', async () => {
    const response = await post('{"tenantId":"other"}')
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toContain('no-store')
    expect(m.reuse.mock.calls[0]![1]).toBe(owner)
    await get('CMP')
    expect(m.source.mock.calls[0]![1]).toBe('mine')
  })
  it('refuses broken and oversized requests', async () => {
    expect((await post('{')).status).toBe(400)
    expect((await post('a'.repeat(2001))).status).toBe(413)
    expect(m.reuse).not.toHaveBeenCalled()
  })
  it('chooses no segment when Klaviyo does not say who it went to', async () => {
    expect(await (await get('CMP')).json()).toEqual({ sentTo: ['SEG90'] })
    m.sentTo.mockRejectedValue(new Error('unreadable'))
    expect(await (await get('CMP')).json()).toEqual({ sentTo: null })
    expect(await (await get('../x')).json()).toEqual({ sentTo: null })
  })
})
