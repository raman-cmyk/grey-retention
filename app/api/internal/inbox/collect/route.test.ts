// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
const mocks = vi.hoisted(() => ({
  collect: vi.fn(),
  service: vi.fn(),
  schedule: vi.fn(),
  consume: vi.fn()
}))
vi.mock('@/features/inbox/collect-run', () => ({ collectInbox: mocks.collect }))
vi.mock('@/features/inbox/collection-schedule', () => ({
  ensureInboxSchedule: mocks.schedule,
  consumeInboxScheduleToken: mocks.consume
}))
vi.mock('@/lib/supabase/service', () => ({
  createServiceClient: mocks.service
}))
import { GET } from './route'
afterEach(() => {
  vi.clearAllMocks()
  vi.unstubAllEnvs()
})
const request = (authorization?: string) =>
  new NextRequest('https://example.com/api/internal/inbox/collect', {
    headers: authorization ? { authorization } : {}
  })
describe('automatic inbox collection endpoint', () => {
  it('rejects unauthenticated requests before accessing the database', async () => {
    vi.stubEnv('CRON_SECRET', 'x'.repeat(40))
    expect((await GET(request())).status).toBe(401)
    expect(mocks.service).not.toHaveBeenCalled()
    expect(mocks.schedule).not.toHaveBeenCalled()
  })
  it('runs the existing idempotent collector with cron authorization and exposes counts only', async () => {
    const secret = 'x'.repeat(40)
    vi.stubEnv('CRON_SECRET', secret)
    mocks.service.mockReturnValue({})
    mocks.collect.mockResolvedValue({ state: 'done', recorded: 2 })
    const response = await GET(request('Bearer ' + secret))
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ state: 'done', recorded: 2 })
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(mocks.schedule).toHaveBeenCalledWith({})
  })
  it('accepts a one-use database token and rejects its replay', async () => {
    vi.stubEnv('CRON_SECRET', 'x'.repeat(40))
    mocks.service.mockReturnValue({})
    mocks.consume.mockResolvedValueOnce(true).mockResolvedValueOnce(false)
    mocks.collect.mockResolvedValue({ state: 'done', recorded: 0, more: false })
    const authorization = 'Bearer ' + 'a'.repeat(64)
    expect((await GET(request(authorization))).status).toBe(200)
    expect((await GET(request(authorization))).status).toBe(401)
    expect(mocks.collect).toHaveBeenCalledTimes(1)
    expect(mocks.consume).toHaveBeenCalledWith({}, 'a'.repeat(64))
  })
  it('reports a collector failure without provider text', async () => {
    const secret = 'x'.repeat(40)
    vi.stubEnv('CRON_SECRET', secret)
    mocks.service.mockReturnValue({})
    mocks.collect.mockRejectedValue(Error('private provider text'))
    const response = await GET(request('Bearer ' + secret))
    expect(response.status).toBe(500)
    expect(await response.json()).toEqual({
      state: 'failed',
      code: 'inbox_collect_failed'
    })
  })
})
