// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
vi.mock('server-only', () => ({}))
const m = vi.hoisted(() => ({
  context: vi.fn(),
  origin: vi.fn(),
  call: vi.fn()
}))
vi.mock('@/features/auth/application/request-context', () => ({
  resolveRequestContext: m.context
}))
vi.mock('@/features/gros/request-origin', () => ({ sameGrosOrigin: m.origin }))
vi.mock('@/lib/supabase/service', () => ({ createServiceClient: () => ({}) }))
vi.mock('@/features/segments/service', async (load) => ({
  ...(await load<typeof import('@/features/segments/service')>()),
  segmentCall: m.call
}))
import { segmentRequest } from '@/features/segments/service'
import { POST } from './route'
const post = (body = '{}') =>
  POST(
    new NextRequest('https://example.test/api/v1/campaign-segments', {
      method: 'POST',
      body
    })
  )
const owner = { kind: 'client', tenantRole: 'owner', tenantId: 'mine' }
beforeEach(() => {
  vi.clearAllMocks()
  m.origin.mockReturnValue(true)
  m.context.mockResolvedValue(owner)
  m.call.mockResolvedValue({ people: 3 })
  vi.stubEnv('AUTH_MODE', 'supabase')
})
describe('Describe a segment API boundary', () => {
  it('answers only a signed-in owner on our own site', async () => {
    m.origin.mockReturnValue(false)
    expect((await post()).status).toBe(403)
    m.origin.mockReturnValue(true)
    m.context.mockResolvedValue(null)
    expect((await post()).status).toBe(401)
    m.context.mockResolvedValue({ ...owner, tenantRole: 'staff' })
    expect((await post()).status).toBe(403)
    expect(m.call).not.toHaveBeenCalled()
  })
  it('takes the workspace from the session, never from the request', async () => {
    const response = await post('{"tenantId":"other"}')
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toContain('no-store')
    expect(m.call.mock.calls[0]![1]).toBe(owner)
    expect(
      segmentRequest.safeParse({ op: 'people', id: 'Seg1', tenantId: 'other' })
        .success
    ).toBe(false)
  })
  it('gives plain words for what goes wrong, and never the raw error', async () => {
    expect((await post('not json')).status).toBe(400)
    expect((await post('x'.repeat(21_000))).status).toBe(413)
    m.call.mockRejectedValue(new Error('secret detail'))
    expect(JSON.stringify(await (await post()).json())).not.toContain('secret')
  })
})
