import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const service = vi.hoisted(() => ({ createServiceClient: vi.fn() }))
vi.mock('@/lib/supabase/service', () => service)
const worker = vi.hoisted(() => ({
  runPhotoChecks: vi.fn(async () => ({
    checked: 7,
    failed: 1,
    mode: 'model'
  })),
  photoChecker: vi.fn((): { mode: string } | null => null)
}))
vi.mock('@/features/popups/photo-check-worker', () => worker)
const reader = vi.hoisted(() => ({ revivePhotoChecks: vi.fn(async () => 0) }))
vi.mock('@/features/popups/photo-reader', () => reader)
const galleries = vi.hoisted(() => ({ queueGalleries: vi.fn(async () => 2) }))
vi.mock('@/features/photo-tags/galleries', () => galleries)

import { GET } from '@/app/api/internal/photo-checks/route'

// POP-FIX-105: the photo-check route the scheduled workflow calls after the
// sweep. Fake worker only: nothing is checked here.
const secret = 'test-cron-secret-0123456789abcdef'
const call = (auth?: string) =>
  GET(
    new Request('https://app.example/api/internal/photo-checks', {
      headers: auth ? { authorization: auth } : {}
    })
  )

describe('GET /api/internal/photo-checks', () => {
  beforeEach(() => {
    vi.stubEnv('CRON_SECRET', secret)
    service.createServiceClient.mockReturnValue({})
    worker.runPhotoChecks.mockClear()
    reader.revivePhotoChecks.mockClear()
  })
  afterEach(() => vi.unstubAllEnvs())

  it('refuses a missing or wrong secret without checking anything', async () => {
    expect((await call()).status).toBe(401)
    expect((await call('Bearer wrong')).status).toBe(401)
    expect(worker.runPhotoChecks).not.toHaveBeenCalled()
  })

  it('checks photos for up to 100 s and answers counts only', async () => {
    const before = Date.now()
    const response = await call(`Bearer ${secret}`)
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      photos: { checked: 7, failed: 1, mode: 'model' },
      galleries: 2
    })
    const [, options] = worker.runPhotoChecks.mock.calls[0] as unknown as [
      unknown,
      { deadline: number; details: boolean }
    ]
    // PHOTO-TAG-002: older checks get their design details with time left.
    expect(options.details).toBe(true)
    expect(options.deadline - before).toBeGreaterThanOrEqual(99_000)
    expect(options.deadline - Date.now()).toBeLessThanOrEqual(100_000)
  })

  it('queues fixed photos again once, before the checks, only when a model looks (ONB-202)', async () => {
    await call(`Bearer ${secret}`)
    worker.photoChecker.mockReturnValueOnce({ mode: 'sample' })
    await call(`Bearer ${secret}`)
    expect(reader.revivePhotoChecks).not.toHaveBeenCalled()
    worker.runPhotoChecks.mockClear()
    worker.photoChecker.mockReturnValueOnce({ mode: 'model' })
    await call(`Bearer ${secret}`)
    expect(reader.revivePhotoChecks).toHaveBeenCalledTimes(1)
    expect(worker.runPhotoChecks).toHaveBeenCalledTimes(1)
    expect(reader.revivePhotoChecks.mock.invocationCallOrder[0]!).toBeLessThan(
      worker.runPhotoChecks.mock.invocationCallOrder[0]!
    )
  })

  it('says when the photo queue could not be read', async () => {
    worker.runPhotoChecks.mockResolvedValueOnce({
      state: 'failed',
      code: 'claim_failed'
    } as never)
    expect((await call(`Bearer ${secret}`)).status).toBe(500)
  })
})
