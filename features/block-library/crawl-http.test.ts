// @vitest-environment node
import { beforeEach, afterEach, describe, it, expect, vi } from 'vitest'
vi.mock('server-only', () => ({}))
const state = vi.hoisted(() => ({
  auth: vi.fn(),
  client: vi.fn(),
  service: vi.fn(),
  run: vi.fn(),
  after: vi.fn()
}))
vi.mock('next/server', async (original) => ({
  ...(await original<typeof import('next/server')>()),
  after: state.after
}))
vi.mock('@/features/auth/application/request-context', () => ({
  resolveRequestContext: state.auth
}))
vi.mock('@/lib/supabase/server', () => ({ createClient: state.client }))
vi.mock('@/lib/supabase/service', () => ({
  createServiceClient: state.service
}))
vi.mock('./crawl-continuation', () => ({ continueLibraryCrawl: vi.fn() }))
vi.mock('./crawl-worker', () => ({ runLibraryCrawl: state.run }))
import { adminCrawl } from './crawl-http'
const crawl = {
  id: '00000000-0000-4000-8000-000000000001',
  status: 'running',
  error: null,
  updatedAt: '2026-12-10T00:00:00Z',
  total: 90,
  done: 0,
  failed: 0,
  skipped: 0,
  layouts: 0,
  newLayouts: 0
}
let rpc: ReturnType<typeof vi.fn>
const request = (command: unknown = 'start', origin = 'https://gros.example') =>
  new Request('https://gros.example/api/v1/admin/library-crawl', {
    method: 'POST',
    headers: { origin, 'content-type': 'application/json' },
    body: JSON.stringify({ command })
  })
beforeEach(() => {
  rpc = vi.fn(async () => ({ data: crawl, error: null }))
  state.auth.mockResolvedValue({ kind: 'admin', adminRole: 'super_admin' })
  state.client.mockResolvedValue({ rpc })
  state.service.mockReturnValue({ service: true })
  state.run.mockResolvedValue({ ran: true, processed: 0, error: null })
})
afterEach(() => vi.resetAllMocks())
describe('admin crawl HTTP boundary', () => {
  it('denies unauthenticated requests before reading data', async () => {
    state.auth.mockResolvedValue(null)
    expect((await adminCrawl(request(), true)).status).toBe(401)
    expect(state.client).not.toHaveBeenCalled()
  })
  it('plain admins can read progress but cannot start work', async () => {
    state.auth.mockResolvedValue({ kind: 'admin', adminRole: 'admin' })
    expect((await adminCrawl(request(), false)).status).toBe(200)
    expect((await adminCrawl(request(), true)).status).toBe(403)
    expect(state.after).not.toHaveBeenCalled()
  })
  it('requires a same-origin mutation and a known bounded command', async () => {
    expect(
      (await adminCrawl(request('start', 'https://foreign.example'), true))
        .status
    ).toBe(403)
    expect((await adminCrawl(request('unknown'), true)).status).toBe(400)
    const huge = request()
    huge.headers.set('content-length', '9000')
    expect((await adminCrawl(huge, true)).status).toBe(413)
    expect(rpc).not.toHaveBeenCalled()
  })
  it('saves the run before deferring its worker and returns validated progress', async () => {
    const response = await adminCrawl(request(), true)
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ crawl })
    expect(rpc).toHaveBeenCalledWith('admin_library_crawl', {
      command: 'start'
    })
    expect(state.run).not.toHaveBeenCalled()
    await state.after.mock.calls[0]![0]()
    expect(state.run).toHaveBeenCalledWith({ service: true })
  })
  it('read and pause never launch a background browser', async () => {
    await adminCrawl(request(), false)
    await adminCrawl(request('pause'), true)
    expect(state.after).not.toHaveBeenCalled()
  })
  it('reports worker configuration failure and keeps the saved run reviewable', async () => {
    state.service.mockReturnValue(null)
    const response = await adminCrawl(request(), true)
    expect(response.status).toBe(503)
    expect((await response.json()).crawl).toEqual(crawl)
  })
  it('does not pretend invalid backend progress is a success', async () => {
    rpc.mockResolvedValueOnce({ data: { status: 'done' }, error: null })
    expect((await adminCrawl(request(), false)).status).toBe(503)
  })
})
