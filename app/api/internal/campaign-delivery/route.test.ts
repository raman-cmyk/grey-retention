// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
const m = vi.hoisted(() => ({
  db: vi.fn(),
  automation: vi.fn(),
  run: vi.fn(),
  move: vi.fn()
}))
vi.mock('@/lib/supabase/service', () => ({ createServiceClient: m.db }))
vi.mock('@/features/campaign-workspace/automation', () => ({
  runCampaignAutomation: m.automation
}))
vi.mock('@/features/campaign-workspace/delivery-worker', () => ({
  runBuildDelivery: m.run
}))
vi.mock('@/features/campaign-workspace/move-worker', () => ({
  runCampaignMove: m.move
}))
import { GET } from './route'
import { NextRequest } from 'next/server'
beforeEach(() => {
  vi.clearAllMocks()
  vi.stubEnv('CRON_SECRET', 'local-campaign-delivery-cron-secret-1234567890')
  m.db.mockReturnValue({})
  m.automation.mockResolvedValue({ queued: 0, blocked: 0 })
  m.run.mockResolvedValue(false)
  m.move.mockResolvedValue(false)
})
afterEach(() => vi.unstubAllEnvs())
describe('independent campaign delivery sweep', () => {
  it('denies anonymous callers before database or worker access', async () => {
    expect(
      (
        await GET(
          new NextRequest('https://example.test/api/internal/campaign-delivery')
        )
      ).status
    ).toBe(401)
    expect(m.db).not.toHaveBeenCalled()
  })
  it('runs persisted delivery independently of model generation', async () => {
    m.run
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce(true)
      .mockResolvedValue(false)
    const r = await GET(
      new NextRequest('https://example.test/api/internal/campaign-delivery', {
        headers: {
          authorization: 'Bearer local-campaign-delivery-cron-secret-1234567890'
        }
      })
    )
    expect(r.status).toBe(200)
    expect(await r.json()).toMatchObject({ checked: 2 })
    expect(m.automation).toHaveBeenCalledOnce()
    expect(m.run).toHaveBeenCalledTimes(3)
    expect(r.headers.get('cache-control')).toBe('no-store')
  })
  it('finishes moves first, so a moved campaign is never left half way', async () => {
    m.move.mockResolvedValueOnce(true).mockResolvedValue(false)
    const r = await GET(
      new NextRequest('https://example.test/api/internal/campaign-delivery', {
        headers: {
          authorization: 'Bearer local-campaign-delivery-cron-secret-1234567890'
        }
      })
    )
    expect(await r.json()).toMatchObject({ moved: 1 })
    expect(m.move.mock.invocationCallOrder[0]).toBeLessThan(
      m.automation.mock.invocationCallOrder[0]!
    )
  })
  it('caps each sweep even with a continuous ready backlog', async () => {
    m.run.mockResolvedValue(true)
    const r = await GET(
      new NextRequest('https://example.test/api/internal/campaign-delivery', {
        headers: {
          authorization: 'Bearer local-campaign-delivery-cron-secret-1234567890'
        }
      })
    )
    expect((await r.json()).checked).toBe(20)
  })
})
