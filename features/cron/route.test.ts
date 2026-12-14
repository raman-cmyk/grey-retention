import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('server-only', () => ({}))
const scheduler = vi.hoisted(() => ({
  runScheduledJobs: vi.fn(),
  scheduleLimits: { budgetMs: 40_000 }
}))
const service = vi.hoisted(() => ({ createServiceClient: vi.fn() }))
vi.mock('@/features/cron/scheduler', () => scheduler)
vi.mock('@/lib/supabase/service', () => service)
vi.mock('@/features/integrations/worker', () => ({ runFixtureJobs: vi.fn() }))
const inbox = vi.hoisted(() => ({ runInboxStep: vi.fn() }))
vi.mock('@/features/inbox/step', () => inbox)
const strategy = vi.hoisted(() => ({
  runStrategyRuns: vi.fn(async () => ({ ran: 1 }))
}))
vi.mock('@/features/strategy/worker', () => strategy)
const stores = vi.hoisted(() => ({
  ownStore: { load: async () => ({}) },
  onboardedStrategyData: vi.fn()
}))
vi.mock('@/features/onboarding/strategy-data', () => ({
  onboardedStrategyData: stores.onboardedStrategyData
}))
const emails = vi.hoisted(() => ({
  runEmailBuilds: vi.fn(async () => ({ ran: 2 }))
}))
vi.mock('@/features/email-build/worker', () => emails)
const push = vi.hoisted(() => ({ draftPusherFor: vi.fn(() => ({})) }))
vi.mock('@/features/klaviyo-push/live', () => push)
const notices = vi.hoisted(() => ({
  sendNoticeEmails: vi.fn(async () => ({ sent: 3 }))
}))
vi.mock('@/features/notifications/email', () => notices)
const photos = vi.hoisted(() => ({
  photoCheckStep: { concurrency: 4 },
  runPhotoChecks: vi.fn(async () => ({
    checked: 2,
    failed: 0,
    mode: 'sample'
  }))
}))
vi.mock('@/features/popups/photo-check-worker', () => photos)

import { GET } from '@/app/api/internal/jobs/route'

const secret = 'original-synthetic-cron-secret-32-characters'
const request = (authorization?: string) =>
  new NextRequest('http://127.0.0.1:3100/api/internal/jobs', {
    headers: authorization ? { authorization } : {}
  })

describe('GET /api/internal/jobs (scheduled sweep)', () => {
  beforeEach(() => {
    vi.stubEnv('CRON_SECRET', secret)
    vi.stubEnv('ADAPTER_MODE', 'fake')
    service.createServiceClient.mockReturnValue({})
    stores.onboardedStrategyData.mockReturnValue(stores.ownStore)
    inbox.runInboxStep.mockResolvedValue({
      transport: 'fake',
      ready: true,
      synthetic: true,
      run: {
        state: 'done',
        recorded: 1,
        duplicates: 0,
        unassigned: 2,
        skipped: 0,
        more: false
      }
    })
    scheduler.runScheduledJobs.mockResolvedValue({
      tenants: 2,
      processed: 3,
      failed: 0,
      deferred: 0,
      rounds: 1
    })
    vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
    scheduler.runScheduledJobs.mockReset()
  })

  it('refuses a missing, wrong or non-bearer secret without running anything', async () => {
    for (const header of [
      undefined,
      'Bearer wrong',
      `Basic ${secret}`,
      `Bearer ${secret}x`
    ]) {
      const response = await GET(request(header))
      expect(response.status).toBe(401)
      expect(response.headers.get('cache-control')).toBe('no-store')
    }
    expect(scheduler.runScheduledJobs).not.toHaveBeenCalled()
    expect(inbox.runInboxStep).not.toHaveBeenCalled()
  })

  it('fails closed when the server has no secret configured', async () => {
    vi.stubEnv('CRON_SECRET', '')
    expect((await GET(request(`Bearer ${secret}`))).status).toBe(401)
    expect((await GET(request('Bearer '))).status).toBe(401)
    expect(scheduler.runScheduledJobs).not.toHaveBeenCalled()
  })

  it('checks the secret before revealing anything about configuration', async () => {
    vi.stubEnv('ADAPTER_MODE', 'real')
    service.createServiceClient.mockReturnValue(null)
    expect((await GET(request('Bearer wrong'))).status).toBe(401)
    expect(scheduler.runScheduledJobs).not.toHaveBeenCalled()
  })

  it('reads the inbox but runs no workspace job when live providers are configured', async () => {
    vi.stubEnv('ADAPTER_MODE', 'real')
    const response = await GET(request(`Bearer ${secret}`))
    expect(response.status).toBe(503)
    expect((await response.json()).inbox.ready).toBe(true)
    expect(inbox.runInboxStep).toHaveBeenCalledOnce()
    expect(scheduler.runScheduledJobs).not.toHaveBeenCalled()
    // PICK-107: notification emails sit behind the same gate.
    expect(notices.sendNoticeEmails).not.toHaveBeenCalled()
  })

  it('reports unavailable server configuration', async () => {
    service.createServiceClient.mockReturnValue(null)
    expect((await GET(request(`Bearer ${secret}`))).status).toBe(503)
    expect(scheduler.runScheduledJobs).not.toHaveBeenCalled()
    expect(inbox.runInboxStep).not.toHaveBeenCalled()
  })

  it('gives the workspace jobs only what the inbox left of the budget', async () => {
    let t = 1_000_000
    vi.spyOn(Date, 'now').mockImplementation(() => t)
    inbox.runInboxStep.mockImplementation(async () => {
      t += 15_000
      return {
        transport: 'fake',
        ready: true,
        synthetic: true,
        run: { state: 'busy' }
      }
    })
    await GET(request(`Bearer ${secret}`))
    expect(scheduler.runScheduledJobs).toHaveBeenCalledWith(
      {},
      { limits: { budgetMs: 25_000 } }
    )
  })

  it('leaves the workspace jobs for the next run when the earlier steps used the minute', async () => {
    let t = 1_000_000
    vi.spyOn(Date, 'now').mockImplementation(() => t)
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    emails.runEmailBuilds.mockImplementationOnce(async () => {
      // A live push making an unsafe A/B draft safe ran past its end.
      t += 52_000
      return { ran: 1 }
    })
    const response = await GET(request(`Bearer ${secret}`))
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({
      live: false,
      skipped: 'out_of_time',
      emails: { ran: 1 }
    })
    expect(scheduler.runScheduledJobs).not.toHaveBeenCalled()
  })

  it('gives each Klaviyo push its own window from the email step, never past 45 s into the minute', async () => {
    for (const [inboxMs, end] of [
      [2_000, 27_000],
      [28_000, 45_000]
    ] as const) {
      let t = 1_000_000
      vi.spyOn(Date, 'now').mockImplementation(() => t)
      inbox.runInboxStep.mockImplementationOnce(async () => {
        t += inboxMs
        return { transport: 'fake', ready: true, synthetic: true, run: {} }
      })
      push.draftPusherFor.mockClear()
      await GET(request(`Bearer ${secret}`))
      expect(push.draftPusherFor).toHaveBeenCalledWith(
        {},
        { budgetMs: 25_000, deadline: 1_000_000 + end }
      )
    }
  })

  it('runs the sweep and returns only counts', async () => {
    const response = await GET(request(`Bearer ${secret}`))
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      live: false,
      photos: { checked: 2, failed: 0, mode: 'sample' },
      tenants: 2,
      processed: 3,
      failed: 0,
      deferred: 0,
      rounds: 1,
      inbox: {
        transport: 'fake',
        ready: true,
        synthetic: true,
        run: {
          state: 'done',
          recorded: 1,
          duplicates: 0,
          unassigned: 2,
          skipped: 0,
          more: false
        }
      },
      // GROS-INS-002: brand requests for Observer, off without its Sheet.
      requests: { state: 'off' },
      plans: { ran: 1 },
      emails: { ran: 2 },
      notices: { sent: 3 }
    })
    expect(scheduler.runScheduledJobs).toHaveBeenCalledOnce()
    expect(strategy.runStrategyRuns).toHaveBeenCalledOnce()
    // Plans from the workspace's own store once onboarding read it (ONB-057b).
    const db = service.createServiceClient.mock.results.at(-1)?.value
    expect(stores.onboardedStrategyData).toHaveBeenCalledWith(db)
    expect(strategy.runStrategyRuns).toHaveBeenCalledWith(
      db,
      expect.objectContaining({ data: stores.ownStore })
    )
    expect(emails.runEmailBuilds).toHaveBeenCalledOnce()
    // The inbox is read first, then the workspace jobs.
    expect(inbox.runInboxStep.mock.invocationCallOrder[0]).toBeLessThan(
      scheduler.runScheduledJobs.mock.invocationCallOrder[0]!
    )
  })

  it('runs one wave of photo checks after the plans, emails and pushes (POP-FIX-105)', async () => {
    photos.runPhotoChecks.mockClear()
    emails.runEmailBuilds.mockClear()
    strategy.runStrategyRuns.mockClear()
    const before = Date.now()
    await GET(request(`Bearer ${secret}`))
    expect(photos.runPhotoChecks).toHaveBeenCalledOnce()
    const [, options] = photos.runPhotoChecks.mock.calls[0] as unknown as [
      unknown,
      { deadline: number; maxPhotos: number }
    ]
    expect(options.maxPhotos).toBe(4)
    // Never past 40 s into the route.
    expect(options.deadline).toBeLessThanOrEqual(Date.now() + 40_000)
    expect(options.deadline).toBeGreaterThanOrEqual(before)
    expect(photos.runPhotoChecks.mock.invocationCallOrder[0]).toBeGreaterThan(
      emails.runEmailBuilds.mock.invocationCallOrder[0]!
    )
    expect(photos.runPhotoChecks.mock.invocationCallOrder[0]).toBeGreaterThan(
      strategy.runStrategyRuns.mock.invocationCallOrder[0]!
    )
  })

  it('still runs the workspace jobs when the inbox is not set up', async () => {
    inbox.runInboxStep.mockResolvedValue({
      transport: 'gmail_imap',
      ready: false,
      reason: 'INBOX_IMAP_USER must be the Gmail address of the inbox.'
    })
    const response = await GET(request(`Bearer ${secret}`))
    expect(response.status).toBe(200)
    expect((await response.json()).inbox.ready).toBe(false)
    expect(scheduler.runScheduledJobs).toHaveBeenCalledOnce()
  })

  it('emails notices through the fake mailer, and goes on when that step fails (PICK-107)', async () => {
    await GET(request(`Bearer ${secret}`))
    const db = service.createServiceClient.mock.results.at(-1)?.value
    expect(notices.sendNoticeEmails).toHaveBeenCalledWith(
      db,
      expect.objectContaining({ deliver: expect.any(Function) })
    )
    notices.sendNoticeEmails.mockRejectedValueOnce(
      Object.assign(new Error('claim detail'), { code: 'PGRST301' })
    )
    const response = await GET(request(`Bearer ${secret}`))
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.notices).toEqual({ sent: 0 })
    expect(JSON.stringify(body)).not.toContain('claim detail')
    expect(scheduler.runScheduledJobs).toHaveBeenCalledTimes(2)
  })

  it('returns a safe error when the sweep cannot start', async () => {
    scheduler.runScheduledJobs.mockRejectedValue(
      Object.assign(new Error('relation secret detail'), { code: 'PGRST301' })
    )
    const response = await GET(request(`Bearer ${secret}`))
    expect(response.status).toBe(500)
    const body = JSON.stringify(await response.json())
    expect(body).not.toContain('relation secret detail')
  })
})
