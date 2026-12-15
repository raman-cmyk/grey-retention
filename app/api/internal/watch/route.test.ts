// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const service = vi.hoisted(() => ({ client: null as unknown }))
const watch = vi.hoisted(() => vi.fn())
vi.mock('@/lib/supabase/service', () => ({
  createServiceClient: () => service.client
}))
vi.mock('@/features/operations/pipeline-watch', () => ({
  watchPipelines: watch
}))
import { NextRequest } from 'next/server'
import { GET } from './route'

const secret = 's'.repeat(40)
const call = (auth?: string) =>
  GET(
    new NextRequest('https://app.test/api/internal/watch', {
      headers: auth ? { authorization: auth } : {}
    })
  )

describe('GET /api/internal/watch (OPS-WATCH-001)', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    watch.mockReset()
    service.client = null
  })

  it('refuses a call without the cron secret, before reading anything', async () => {
    vi.stubEnv('CRON_SECRET', secret)
    service.client = {}
    expect((await call()).status).toBe(401)
    expect((await call('Bearer wrong')).status).toBe(401)
    expect(watch).not.toHaveBeenCalled()
  })

  it('answers 503 without a server client', async () => {
    vi.stubEnv('CRON_SECRET', secret)
    expect((await call(`Bearer ${secret}`)).status).toBe(503)
  })

  it('returns the report, uncached, and a bare code when the read fails', async () => {
    vi.stubEnv('CRON_SECRET', secret)
    service.client = {}
    watch.mockResolvedValueOnce({ ok: true, checkedAt: 'x', problems: [] })
    const ok = await call(`Bearer ${secret}`)
    expect(ok.status).toBe(200)
    expect(ok.headers.get('cache-control')).toBe('no-store')
    expect(await ok.json()).toEqual({ ok: true, checkedAt: 'x', problems: [] })
    watch.mockRejectedValueOnce(new Error('db down: secret detail'))
    const failed = await call(`Bearer ${secret}`)
    expect(failed.status).toBe(500)
    expect(await failed.json()).toEqual({
      error: 'pipeline_watch_read_failed'
    })
  })
})
