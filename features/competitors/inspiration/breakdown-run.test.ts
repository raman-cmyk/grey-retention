// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const readers = vi.hoisted(() => ({ originals: vi.fn(), allowed: vi.fn() }))
vi.mock('@/features/competitors/inbox/original-previews', () => ({
  originalPreviews: readers.originals
}))
vi.mock('@/features/competitors/inbox/observer-access', () => ({
  observerAllowed: readers.allowed
}))
beforeEach(() => {
  readers.originals.mockReset().mockResolvedValue(new Map())
  readers.allowed.mockReset().mockImplementation(async (rows) => rows)
})
afterEach(() => vi.useRealTimers())

import { NextRequest } from 'next/server'
import { breakdownTopics, factsBreakdown, breakdownStats } from './breakdown'
import {
  isDue,
  originalReadMs,
  runBreakdowns,
  writeBreakdownNow
} from './breakdown-run'

const now = Date.parse('2026-12-07T12:00:00Z')
const day = 86_400_000
const iso = (daysAgo: number) => new Date(now - daysAgo * day).toISOString()

describe('isDue (INS-BRK-001)', () => {
  const stored = (daysAgo: number, over = {}) => ({
    writtenAt: now - daysAgo * day,
    latestEmailAt: now - 3 * day,
    source: 'ai' as const,
    logoCheckedAt: null,
    ...over
  })
  const due = (c: Parameters<typeof isDue>[0], live = true) =>
    isDue(c, { now, live })

  it('writes a new brand once it has emails, and clears one with none left', () => {
    expect(due({ stored: null, newestEmailAt: now - day })).toBe(true)
    expect(due({ stored: null, newestEmailAt: null })).toBe(false)
    expect(due({ stored: stored(0.5), newestEmailAt: null })).toBe(true)
  })
  it('refreshes weekly, sooner after new emails, and retries the AI a day on', () => {
    const newest = now - 3 * day
    expect(due({ stored: stored(7), newestEmailAt: newest })).toBe(true)
    expect(due({ stored: stored(3), newestEmailAt: newest })).toBe(false)
    expect(due({ stored: stored(3), newestEmailAt: now - day })).toBe(true)
    expect(due({ stored: stored(1), newestEmailAt: now - day / 2 })).toBe(false)
    const facts = stored(1, { source: 'facts' })
    expect(due({ stored: facts, newestEmailAt: newest })).toBe(true)
    // Without a live AI, a breakdown from the numbers is not retried.
    expect(due({ stored: facts, newestEmailAt: newest }, false)).toBe(false)
  })
})

/** A fake database: each table answers its rows; calls are recorded. */
function fakeDb(tables: Record<string, unknown[]>) {
  const queries: { table: string; method: string; args: unknown[] }[] = []
  const rpc = vi.fn<
    (
      name: string,
      args: Record<string, unknown>
    ) => Promise<{ data: null; error: null }>
  >(async () => ({ data: null, error: null }))
  const from = (table: string) => {
    const builder: Record<string, unknown> = {}
    for (const m of ['select', 'eq', 'is', 'not', 'gte', 'order', 'in'])
      builder[m] = (...args: unknown[]) => {
        queries.push({ table, method: m, args })
        return builder
      }
    builder.range = () => builder
    builder.limit = () => builder
    builder.then = (resolve: (v: unknown) => unknown) =>
      resolve({ data: tables[table] ?? [], error: null })
    return builder
  }
  return { db: { from, rpc } as never, rpc, queries }
}

const facts = (daysAgo: number, angle = 'sale') => ({
  version: 2,
  subject: 'Up to 30% off',
  preview: null,
  offer: { kind: 'percent', value: 30, code: null },
  angle,
  cta: 'Shop',
  sentAt: iso(daysAgo),
  blockSequence: ['hero_image', 'cta'],
  textRatio: 0.1,
  sections: 3
})

const tables = (synthetic = false) => ({
  competitor_subscriptions: [{ capture_id: 'cap-1', label: 'Acme' }],
  competitor_captures: [{ id: 'cap-1', domain: 'acme.test', synthetic }],
  competitor_breakdowns: [],
  competitor_emails: [
    {
      id: 'e1',
      subject: 'Up to 30% off',
      received_at: iso(1),
      facts: facts(1)
    },
    {
      id: 'e2',
      subject: 'New in',
      received_at: iso(5),
      facts: facts(5, 'launch')
    }
  ]
})

const storedReport = () =>
  factsBreakdown(
    breakdownStats(
      tables().competitor_emails.map((e) => ({
        id: e.id,
        subject: e.subject,
        receivedAt: e.received_at,
        facts: e.facts
      })),
      { now }
    )!
  )

describe('runBreakdowns (INS-BRK-001)', () => {
  const offline = {
    AI_DEFAULT_PROVIDER: 'fake',
    SITE_READER_MODE: 'sample'
  } as unknown as NodeJS.ProcessEnv

  it('writes a breakdown from the numbers when no live AI is set up', async () => {
    const { db, rpc } = fakeDb(tables())
    const ai = vi.fn()
    const run = await runBreakdowns(db, { env: offline, now: () => now, ai })
    expect(run).toEqual({
      state: 'done',
      live: false,
      due: 1,
      written: 1,
      ai: 0,
      skipped: 0
    })
    expect(ai).not.toHaveBeenCalled()
    const [name, args] = rpc.mock.calls[0] as unknown as [
      string,
      Record<string, unknown>
    ]
    expect(name).toBe('save_competitor_breakdown')
    expect(args).toMatchObject({
      capture: 'cap-1',
      source: 'facts',
      emails_read: 2,
      window_days: 30,
      latest_email_at: iso(1),
      // The sample site reader looks for no logo: the stored one stays.
      logo_url: '',
      logo_checked: false
    })
    expect(
      (args.breakdown as { points: { topic: string }[] }).points.map(
        (p) => p.topic
      )
    ).toEqual([...breakdownTopics])
  })

  it('uses a checked AI answer, and the numbers when the answer is not usable', async () => {
    const live = {
      ...offline,
      AI_DEFAULT_PROVIDER: 'gemini',
      GEMINI_API_KEY: 'k'
    } as NodeJS.ProcessEnv
    const answer = Object.fromEntries([
      ['headline', 'A discount-led sender.'],
      ...breakdownTopics.map((t) => [t, `Line about ${t}.`])
    ])
    const good = fakeDb(tables())
    const ai = vi.fn<(call: unknown) => Promise<never>>(
      async () => ({ ok: true, content: answer }) as never
    )
    const run = await runBreakdowns(good.db, { env: live, now: () => now, ai })
    expect(run).toMatchObject({ live: true, written: 1, ai: 1 })
    expect(ai.mock.calls[0]![0]).toMatchObject({
      tenantId: null,
      callerKey: 'breakdown:cap-1',
      purpose: 'review'
    })
    // The brand's website, never a workspace's own label, goes to the AI.
    const sent = JSON.stringify(ai.mock.calls[0]![0])
    expect(sent).toContain('acme.test')
    expect(sent).not.toContain('Acme')
    expect(good.rpc.mock.calls[0]![1]).toMatchObject({
      source: 'ai',
      breakdown: { headline: 'A discount-led sender.' }
    })
    const bad = fakeDb(tables())
    const failing = vi.fn(async () => ({ ok: false, code: 'timeout' }) as never)
    await runBreakdowns(bad.db, { env: live, now: () => now, ai: failing })
    expect(bad.rpc.mock.calls[0]![1]).toMatchObject({ source: 'facts' })
    // A sample brand is never sent to the paid AI.
    const sample = fakeDb(tables(true))
    const unused = vi.fn()
    await runBreakdowns(sample.db, { env: live, now: () => now, ai: unused })
    expect(unused).not.toHaveBeenCalled()
  })

  it('leaves a fresh breakdown alone and reports a failure without throwing', async () => {
    const fresh = fakeDb({
      ...tables(),
      competitor_breakdowns: [
        {
          breakdown: storedReport(),
          capture_id: 'cap-1',
          written_at: iso(0.5),
          latest_email_at: iso(1),
          source: 'ai',
          logo_checked_at: null
        }
      ]
    })
    const run = await runBreakdowns(fresh.db, { env: offline, now: () => now })
    expect(run).toMatchObject({ due: 0, written: 0 })
    expect(fresh.rpc).not.toHaveBeenCalled()
    // A brand whose emails are all gone loses its breakdown.
    const emptied = fakeDb({
      ...tables(),
      competitor_emails: [],
      competitor_breakdowns: [
        {
          breakdown: storedReport(),
          capture_id: 'cap-1',
          written_at: iso(3),
          latest_email_at: iso(4),
          source: 'ai',
          logo_checked_at: null
        }
      ]
    })
    expect(
      await runBreakdowns(emptied.db, { env: offline, now: () => now })
    ).toMatchObject({ due: 1, written: 0, skipped: 1 })
    expect(emptied.rpc.mock.calls[0]).toEqual([
      'clear_competitor_breakdown',
      { capture: 'cap-1' }
    ])
    const broken = {
      from: () => {
        throw Object.assign(Error(), { code: 'boom' })
      }
    } as never
    expect(await runBreakdowns(broken, { env: offline })).toEqual({
      state: 'failed',
      code: 'boom'
    })
  })
})

describe('writeBreakdownNow: Write report now (INS-BRK-001)', () => {
  const offline = {
    AI_DEFAULT_PROVIDER: 'fake',
    SITE_READER_MODE: 'sample'
  } as unknown as NodeJS.ProcessEnv
  const live = {
    ...offline,
    AI_DEFAULT_PROVIDER: 'gemini',
    GEMINI_API_KEY: 'k'
  } as NodeJS.ProcessEnv
  const stored = (daysAgo: number) => ({
    breakdown: storedReport(),
    capture_id: 'cap-1',
    written_at: iso(daysAgo),
    latest_email_at: iso(1),
    source: 'ai',
    logo_checked_at: null
  })

  it('writes a brand that is not due yet, with the AI when it is live', async () => {
    // Written 6 hours ago: the hourly run would wait; the button does not.
    const { db, rpc } = fakeDb({
      ...tables(),
      competitor_breakdowns: [stored(0.25)]
    })
    const answer = Object.fromEntries([
      ['headline', 'A discount-led sender.'],
      ...breakdownTopics.map((t) => [t, `Line about ${t}.`])
    ])
    const ai = vi.fn(async () => ({ ok: true, content: answer }) as never)
    expect(
      await writeBreakdownNow(db, 'cap-1', { env: live, now: () => now, ai })
    ).toEqual({ state: 'written', source: 'ai' })
    expect(ai).toHaveBeenCalledOnce()
    expect(rpc.mock.calls[0]![0]).toBe('save_competitor_breakdown')
    expect(rpc.mock.calls[0]![1]).toMatchObject({
      capture: 'cap-1',
      source: 'ai'
    })
  })

  it('writes from the numbers without live AI, and never sends a sample brand to it', async () => {
    const offlineRun = fakeDb(tables())
    expect(
      await writeBreakdownNow(offlineRun.db, 'cap-1', {
        env: offline,
        now: () => now
      })
    ).toEqual({ state: 'written', source: 'facts' })
    const sample = fakeDb(tables(true))
    const unused = vi.fn()
    expect(
      await writeBreakdownNow(sample.db, 'cap-1', {
        env: live,
        now: () => now,
        ai: unused
      })
    ).toEqual({ state: 'written', source: 'facts' })
    expect(unused).not.toHaveBeenCalled()
  })

  it('reads captured originals immediately when no background facts exist', async () => {
    const original =
      '<table width="600"><tr><td><img width="600" src="https://images.example/hero.jpg"></td></tr><tr><td>Save 25% off with code SAVE25. Shop our new collection.</td></tr></table>'
    readers.originals.mockResolvedValue(
      new Map([['message-1', { html: original, format: 'design' }]])
    )
    const { db, rpc, queries } = fakeDb({
      ...tables(),
      competitor_emails: [
        {
          id: 'untagged',
          subject: 'Our new collection',
          received_at: iso(1),
          facts: null,
          inbox_message_id: 'message-1',
          external_id: 'msg:1',
          synthetic: false,
          safe_html: '',
          text_content: ''
        }
      ]
    })
    expect(
      await writeBreakdownNow(db, 'cap-1', { env: offline, now: () => now })
    ).toEqual({ state: 'written', source: 'facts' })
    expect(readers.originals).toHaveBeenCalledWith([
      expect.objectContaining({ id: 'untagged' })
    ])
    expect(queries).not.toContainEqual(
      expect.objectContaining({
        table: 'competitor_emails',
        method: 'not',
        args: ['facts', 'is', null]
      })
    )
    expect(queries).toContainEqual({
      table: 'competitor_emails',
      method: 'is',
      args: ['removed_at', null]
    })
    expect(rpc.mock.calls[0]![1]).toMatchObject({
      emails_read: 1,
      breakdown: {
        points: expect.arrayContaining([
          expect.objectContaining({
            topic: 'offers',
            text: expect.stringContaining('25% off')
          })
        ])
      }
    })
  })

  it('still writes useful subject facts when Storage fails, without inventing a design', async () => {
    readers.originals.mockRejectedValue(new Error('Storage unavailable'))
    const { db, rpc } = fakeDb({
      ...tables(),
      competitor_emails: [
        {
          id: 'untagged',
          subject: 'Save 20% off',
          received_at: iso(1),
          facts: null,
          inbox_message_id: 'unavailable',
          safe_html: '',
          text_content: ''
        }
      ]
    })
    expect(
      await writeBreakdownNow(db, 'cap-1', { env: offline, now: () => now })
    ).toMatchObject({ state: 'written' })
    const report = rpc.mock.calls[0]![1].breakdown as {
      points: { topic: string; text: string }[]
    }
    expect(report.points.find((p) => p.topic === 'offers')?.text).toContain(
      '20% off'
    )
    expect(report.points.find((p) => p.topic === 'design')?.text).toBe(
      'Design details are not available for these emails yet.'
    )
  })

  it('finishes with available facts when original Storage stalls', async () => {
    vi.useFakeTimers()
    readers.originals.mockReturnValue(new Promise(() => {}))
    const { db, rpc } = fakeDb({
      ...tables(),
      competitor_emails: [
        {
          id: 'pending',
          subject: 'A new collection',
          received_at: iso(1),
          facts: null,
          safe_html: ''
        }
      ]
    })
    const result = writeBreakdownNow(db, 'cap-1', {
      env: offline,
      now: () => now
    })
    await vi.advanceTimersByTimeAsync(originalReadMs + 1)
    expect(await result).toMatchObject({ state: 'written' })
    expect(rpc).toHaveBeenCalledOnce()
  })

  it('applies curation before original reads and does not send excluded emails to AI', async () => {
    readers.allowed.mockResolvedValue([])
    const { db, rpc } = fakeDb(tables())
    const ai = vi.fn()
    expect(
      await writeBreakdownNow(db, 'cap-1', { env: live, now: () => now, ai })
    ).toEqual({ state: 'no_emails' })
    expect(readers.originals).toHaveBeenCalledWith([])
    expect(rpc).not.toHaveBeenCalled()
    expect(ai).not.toHaveBeenCalled()
  })

  it('refreshes within the cooldown when a new email arrives', async () => {
    const fresh = stored(5 / (24 * 60))
    const { db, rpc } = fakeDb({
      ...tables(),
      competitor_breakdowns: [{ ...fresh, latest_email_at: iso(2) }]
    })
    expect(
      await writeBreakdownNow(db, 'cap-1', { env: offline, now: () => now })
    ).toMatchObject({ state: 'written' })
    expect(rpc).toHaveBeenCalledOnce()
  })

  it('rebuilds an invalid cached report instead of claiming it is fresh', async () => {
    const { db, rpc } = fakeDb({
      ...tables(),
      competitor_breakdowns: [{ ...stored(0), breakdown: { broken: true } }]
    })
    expect(
      await writeBreakdownNow(db, 'cap-1', { env: offline, now: () => now })
    ).toMatchObject({ state: 'written' })
    expect(rpc).toHaveBeenCalledOnce()
  })

  it('coalesces overlapping clicks, falls back after AI failure and allows a retry', async () => {
    const { db, rpc } = fakeDb(tables())
    const ai = vi.fn().mockRejectedValue(new Error('AI unavailable'))
    const options = { env: live, now: () => now, ai }
    const results = await Promise.all([
      writeBreakdownNow(db, 'cap-1', options),
      writeBreakdownNow(db, 'cap-1', options)
    ])
    expect(results).toEqual([
      { state: 'written', source: 'facts' },
      { state: 'written', source: 'facts' }
    ])
    expect(ai).toHaveBeenCalledOnce()
    expect(rpc).toHaveBeenCalledOnce()
    rpc.mockResolvedValueOnce({
      data: null,
      error: { code: 'unavailable' }
    } as never)
    expect(await writeBreakdownNow(db, 'cap-1', options)).toMatchObject({
      state: 'failed',
      code: 'save_failed'
    })
    expect(await writeBreakdownNow(db, 'cap-1', options)).toMatchObject({
      state: 'written'
    })
  })

  it('keeps a report written minutes ago, says when there are no emails, and never throws', async () => {
    const fresh = fakeDb({
      ...tables(),
      competitor_breakdowns: [stored(5 / (24 * 60))]
    })
    const ai = vi.fn()
    expect(
      await writeBreakdownNow(fresh.db, 'cap-1', {
        env: live,
        now: () => now,
        ai
      })
    ).toEqual({ state: 'fresh' })
    expect(ai).not.toHaveBeenCalled()
    expect(fresh.rpc).not.toHaveBeenCalled()
    const empty = fakeDb({ ...tables(), competitor_emails: [] })
    expect(
      await writeBreakdownNow(empty.db, 'cap-1', {
        env: offline,
        now: () => now
      })
    ).toEqual({ state: 'no_emails' })
    expect(empty.rpc).not.toHaveBeenCalled()
    const unknown = fakeDb({ ...tables(), competitor_captures: [] })
    expect(
      await writeBreakdownNow(unknown.db, 'cap-1', { env: offline })
    ).toEqual({ state: 'failed', code: 'brand_unknown' })
    const broken = {
      from: () => {
        throw Object.assign(Error(), { code: 'boom' })
      }
    } as never
    expect(await writeBreakdownNow(broken, 'cap-1', { env: offline })).toEqual({
      state: 'failed',
      code: 'boom'
    })
  })
})

describe('GET /api/internal/inspiration/breakdowns', () => {
  it('refuses a call without the cron secret', async () => {
    vi.stubEnv('CRON_SECRET', 'synthetic-breakdown-cron-secret-32-chars')
    const { GET } =
      await import('@/app/api/internal/inspiration/breakdowns/route')
    const response = await GET(
      new NextRequest(
        'http://127.0.0.1:3100/api/internal/inspiration/breakdowns',
        {
          headers: { authorization: 'Bearer wrong' }
        }
      )
    )
    expect(response.status).toBe(401)
    vi.unstubAllEnvs()
  })
})
