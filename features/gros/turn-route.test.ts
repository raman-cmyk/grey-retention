// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
vi.mock('server-only', () => ({}))
const m = vi.hoisted(() => ({ context: vi.fn(), db: vi.fn(), warn: vi.fn() }))
vi.mock('@/features/auth/application/request-context', () => ({
  resolveRequestContext: m.context
}))
vi.mock('@/lib/supabase/server', () => ({ createClient: m.db }))
vi.mock('@/lib/logger', () => ({ logger: { warn: m.warn } }))
vi.mock('@/features/gros/worker', () => ({ runGrosTurn: vi.fn() }))
import { GET } from '@/app/api/v1/gros/turns/[id]/route'
const id = '00000000-0000-4000-8000-000000000101'
const data = {
  id,
  chat: id,
  status: 'failed',
  progress: 'Reply paused',
  body: 'A saved reply',
  canResume: false
}
const request = () =>
  new NextRequest(`http://localhost/api/v1/gros/turns/${id}`)
const params = () => ({ params: Promise.resolve({ id }) })
beforeEach(() => {
  vi.clearAllMocks()
  m.context.mockResolvedValue({ kind: 'client', tenantId: id })
})
describe('GROS reply polling', () => {
  it('returns the authenticated workspace reply, including a finished failed turn', async () => {
    const rpc = vi.fn().mockResolvedValue({ data, error: null })
    m.db.mockResolvedValue({ rpc })
    const result = await GET(request(), params())
    expect(result.status).toBe(200)
    expect(await result.json()).toEqual(data)
    expect(rpc).toHaveBeenCalledWith('gros_turn_status', { t: id, turn: id })
  })
  it('keeps privacy refusals indistinguishable and diagnoses other failures without logging reply data', async () => {
    const rpc = vi
      .fn()
      .mockResolvedValueOnce({ data: null, error: { code: '42501' } })
      .mockResolvedValueOnce({ data: null, error: { code: 'PGRST202' } })
    m.db.mockResolvedValue({ rpc })
    expect((await GET(request(), params())).status).toBe(404)
    expect((await GET(request(), params())).status).toBe(503)
    expect(m.warn).toHaveBeenLastCalledWith(
      'gros_turn_status_unavailable',
      expect.objectContaining({ code: 'PGRST202' })
    )
    expect(JSON.stringify(m.warn.mock.calls)).not.toContain('A saved reply')
  })
})
