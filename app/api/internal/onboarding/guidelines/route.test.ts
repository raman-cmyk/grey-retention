// @vitest-environment node
import { NextRequest } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  run: vi.fn(),
  service: vi.fn(),
  rpc: vi.fn()
}))
vi.mock('server-only', () => ({}))
vi.mock('@/features/onboarding/guidelines/run', () => ({
  runGuidelinesReadings: mocks.run
}))
vi.mock('@/lib/supabase/service', () => ({
  createServiceClient: mocks.service
}))

import { GET, maxDuration } from './route'

const call = (path: string, secret?: string) =>
  GET(
    new NextRequest(`https://app.example${path}`, {
      headers: secret ? { authorization: `Bearer ${secret}` } : {}
    })
  )
const path = '/api/internal/onboarding/guidelines'

describe('the guidelines readers route (BDI-004b)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubEnv('CRON_SECRET', 'a-long-secret-for-the-test-0123456789')
    mocks.service.mockReturnValue({ rpc: mocks.rpc })
  })

  it('has time for three PDFs', () => {
    expect(maxDuration).toBe(120)
  })

  it('refuses a call without the cron secret', async () => {
    for (const secret of [undefined, 'wrong']) {
      const response = await call(path, secret)
      expect(response.status).toBe(401)
    }
    expect(mocks.service).not.toHaveBeenCalled()
    expect(mocks.run).not.toHaveBeenCalled()
  })

  it('only counts on a peek', async () => {
    mocks.rpc.mockResolvedValue({ data: 2, error: null })
    const response = await call(
      `${path}?peek=1`,
      'a-long-secret-for-the-test-0123456789'
    )
    expect(await response.json()).toEqual({ waiting: 2 })
    expect(mocks.rpc).toHaveBeenCalledWith('guidelines_readings_waiting')
    expect(mocks.run).not.toHaveBeenCalled()
    expect(response.headers.get('cache-control')).toBe('no-store')
  })

  it('runs the reads and answers with counts only', async () => {
    mocks.run.mockResolvedValue({ state: 'done', reads: 1, failed: 0 })
    const done = await call(path, 'a-long-secret-for-the-test-0123456789')
    expect(done.status).toBe(200)
    expect(await done.json()).toEqual({ state: 'done', reads: 1, failed: 0 })
    mocks.run.mockResolvedValue({ state: 'failed', code: 'x' })
    expect(
      (await call(path, 'a-long-secret-for-the-test-0123456789')).status
    ).toBe(500)
  })

  it('says so when the server is not set up', async () => {
    mocks.service.mockReturnValue(null)
    expect(
      (await call(path, 'a-long-secret-for-the-test-0123456789')).status
    ).toBe(503)
  })
})
