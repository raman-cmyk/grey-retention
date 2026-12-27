// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
const m = vi.hoisted(() => ({ db: vi.fn(), run: vi.fn(), revive: vi.fn() }))
vi.mock('@/lib/supabase/service', () => ({ createServiceClient: m.db }))
vi.mock('@/features/needs/check', () => ({ runDailyNeeds: m.run }))
vi.mock('@/features/popups/photo-reader', () => ({
  revivePhotoChecks: m.revive
}))
import { NextRequest } from 'next/server'
import { GET } from './route'

const secret = 'local-needs-check-cron-secret-1234567890-abc'
const call = (authorization?: string) =>
  GET(
    new NextRequest('https://example.test/api/internal/needs', {
      headers: authorization ? { authorization } : {}
    })
  )
const counts = { checked: 2, failed: 1, told: 1, unread: 0 }
beforeEach(() => {
  vi.resetAllMocks()
  vi.stubEnv('CRON_SECRET', secret)
  vi.spyOn(console, 'error').mockImplementation(() => {})
  m.db.mockReturnValue({})
  m.revive.mockResolvedValue(3)
  m.run.mockResolvedValue(counts)
})
afterEach(() => vi.unstubAllEnvs())

describe('daily needs run', () => {
  it('refuses a caller without the secret before any work', async () => {
    for (const r of [await call(), await call('Bearer wrong')]) {
      expect(r.status).toBe(401)
      expect(r.headers.get('cache-control')).toBe('no-store')
    }
    expect(m.db).not.toHaveBeenCalled()
  })
  it('says when the server is not set up', async () => {
    m.db.mockReturnValue(null)
    expect((await call(`Bearer ${secret}`)).status).toBe(503)
    expect(m.revive).not.toHaveBeenCalled()
  })
  it('gives photos their tries back, then checks, with counts only', async () => {
    const r = await call(`Bearer ${secret}`)
    expect(r.status).toBe(200)
    expect(await r.json()).toEqual({ revived: 3, ...counts })
    expect(m.revive.mock.invocationCallOrder[0]).toBeLessThan(
      m.run.mock.invocationCallOrder[0]!
    )
  })
  it('still checks when the photos fail', async () => {
    m.revive.mockRejectedValue(new Error('x'))
    const r = await call(`Bearer ${secret}`)
    expect(r.status).toBe(200)
    expect(await r.json()).toEqual({ revived: null, ...counts })
  })
  it('fails without details when no workspace could be claimed', async () => {
    m.run.mockRejectedValue(new Error('private detail'))
    const r = await call(`Bearer ${secret}`)
    expect(r.status).toBe(500)
    expect(await r.json()).toEqual({ state: 'failed', code: 'needs_run_error' })
  })
})
