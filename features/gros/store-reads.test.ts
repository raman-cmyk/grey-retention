// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
const m = vi.hoisted(() => ({
  history: vi.fn(),
  calendar: vi.fn(),
  needs: vi.fn(),
  learned: vi.fn()
}))
vi.mock('@/features/onboarding/history/read', () => ({
  readKlaviyoHistory: m.history
}))
vi.mock('@/features/campaign-workspace/data', () => ({
  campaignCalendar: m.calendar
}))
vi.mock('@/features/needs/read', () => ({ readNeeds: m.needs }))
vi.mock('@/features/learned/read-model', () => ({
  learnedRows: m.learned,
  sourceWords: { owner_edit: 'From your edits' }
}))
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import type { CampaignCard } from '@/features/campaign-workspace/contracts'
import { buildInsights } from '@/features/audiences/insights'
import { sampleCustomerData } from '@/features/audiences/insights-sample'
import { evaluateNeeds, type NeedFacts } from '@/features/needs/registry'
import { deliveryStatus } from '@/features/campaign-workspace/delivery-status'
import { databaseGrosTools } from './tools'
import {
  calendarReport,
  customerReport,
  readCalendar,
  readCustomers,
  statusReport
} from './store-reads'

const reader = {
  tenant: '00000000-0000-4000-8000-000000000101',
  actor: '00000000-0000-4000-8000-000000000202',
  timezone: 'America/New_York'
}
const now = Date.parse('2026-12-29T12:00:00Z')
const calls: unknown[][] = []
function database(rows: Record<string, unknown> = {}, error: unknown = null) {
  return {
    from: (table: string) => {
      const query: Record<string, unknown> = {}
      for (const method of [
        'select',
        'eq',
        'in',
        'order',
        'limit',
        'maybeSingle'
      ])
        query[method] = (...args: unknown[]) => {
          calls.push([table, method, ...args])
          return query
        }
      query.then = (resolve: (value: unknown) => unknown) =>
        Promise.resolve({ data: rows[table] ?? null, error }).then(resolve)
      return query
    }
  } as unknown as SupabaseClient<Database>
}
const card = (over: Partial<CampaignCard>): CampaignCard => ({
  id: 'one',
  title: 'Winter sale',
  channel: 'email_design',
  state: 'scheduled',
  date: '2026-12-30',
  time: '10:00',
  subject: null,
  html: '<p>long html</p>',
  text: 'long text',
  href: '/plan/email/one',
  ...over
})
const window = {
  from: '2026-12-29',
  days: 7,
  today: '2026-12-29',
  timezone: 'America/New_York'
}
beforeEach(() => {
  vi.clearAllMocks()
  calls.length = 0
  m.calendar.mockResolvedValue({
    view: { cards: [], klaviyoSync: null, error: null },
    klaviyoRead: true
  })
})

describe('the calendar for Ask GROS (GROS-SMART-001)', () => {
  it('separates what goes out by itself from what still waits for him', () => {
    const report = calendarReport(
      [
        card({}),
        card({
          id: 'two',
          title: 'Letter',
          state: 'ready',
          date: '2026-12-31'
        }),
        card({
          id: 'three',
          title: 'Made in Klaviyo',
          state: 'draft',
          klaviyoStatus: 'draft',
          href: 'https://www.klaviyo.com/campaign/X/wizard'
        }),
        card({ id: 'late', title: 'Too late', date: '2027-01-05' }),
        card({ id: 'idea', title: 'An idea', state: 'draft', date: null })
      ],
      window
    )
    expect(report.period).toEqual({
      from: '2026-12-29',
      to: '2027-01-04',
      timezone: 'America/New_York'
    })
    expect(report.items.map((i) => [i.title, i.status])).toEqual([
      ['Winter sale', 'scheduled, goes out by itself'],
      ['Made in Klaviyo', 'draft in Klaviyo, NOT scheduled'],
      ['Letter', 'finished, NOT scheduled: he must schedule it']
    ])
    expect(report.items[0]).toMatchObject({ open: '/plan/email/one' })
    // An address outside the app is never handed on, nor the design itself.
    expect(JSON.stringify(report)).not.toMatch(/klaviyo\.com|long html/)
    expect(report).toMatchObject({
      counts: { scheduled: 1, finished_not_scheduled: 1 },
      without_a_date: [expect.objectContaining({ title: 'An idea' })]
    })
  })

  it('never says a passed schedule was sent', () => {
    const report = calendarReport([card({ date: '2026-12-28' })], {
      ...window,
      from: '2026-12-27'
    })
    expect(report.items[0]?.status).toMatch(/not confirmed as sent/)
  })

  it('never calls an email that may still go out stopped or not scheduled', () => {
    const job = (state: string, intent = 'schedule') => {
      const { label, ...status } = deliveryStatus(undefined, {
        state,
        intent,
        send_at: '2026-12-30T15:00:00Z',
        progress: ''
      })
      return card({ state: status.state, statusLabel: label })
    }
    const report = calendarReport(
      [
        job('unknown'),
        job('blocked'),
        job('checking'),
        job('checking', 'pullback'),
        card({ statusLabel: 'Pulling back to delete', removalPending: true })
      ],
      window
    )
    for (const item of report.items) {
      expect(item.status).not.toMatch(/stopped|NOT scheduled|by itself/)
      expect(item.status).toMatch(/not confirm|may still|can still/)
    }
    expect(report.counts).toMatchObject({
      not_confirmed: 5,
      scheduled: 0,
      being_made: 0,
      stopped: 0
    })
  })

  it('leaves his own unfinished work out of a chat others can see', async () => {
    const chat = '00000000-0000-4000-8000-000000000303'
    const mine = { visibility: 'private', creator_id: reader.actor }
    for (const [asking, rows, privateWork] of [
      [{ ...reader, chat }, { conversations: mine }, true],
      [
        { ...reader, chat },
        { conversations: { ...mine, visibility: 'shared' } },
        false
      ],
      [
        { ...reader, chat },
        { conversations: { ...mine, creator_id: 'other' } },
        false
      ],
      // An unread chat counts as shared.
      [{ ...reader, chat }, {}, false],
      [reader, { conversations: mine }, false]
    ] as const) {
      m.calendar.mockClear()
      const result = await readCalendar(database(rows), asking, null, now)
      expect(m.calendar.mock.calls[0]?.[3]).toEqual({
        worker: true,
        privateWork
      })
      expect('note' in result && /private chat/.test(result.note)).toBe(
        !privateWork
      )
    }
    expect(calls).toContainEqual([
      'conversations',
      'eq',
      'tenant_id',
      reader.tenant
    ])
  })

  it('stays inside the tool limit and counts what it left out', () => {
    const report = calendarReport(
      Array.from({ length: 120 }, (_, i) =>
        card({ id: `c${i}`, title: 't'.repeat(90), subject: 's'.repeat(120) })
      ),
      window
    )
    expect(JSON.stringify(report).length).toBeLessThan(9000)
    expect(report.items.length + report.left_out).toBe(120)
    expect(report.counts.scheduled).toBe(120)
  })

  it('asks for this person’s calendar, every month it touches, with the reason of a stopped email', async () => {
    m.calendar.mockResolvedValue({
      view: {
        cards: [
          card({ id: 'b1', state: 'failed', removal: { kind: 'build' } }),
          // Made fine; only its delivery is unclear, so no build reason.
          card({
            id: 'b2',
            state: 'failed',
            statusLabel: 'Check provider status',
            removal: { kind: 'build' }
          })
        ],
        klaviyoSync: null,
        error: null
      },
      klaviyoRead: false
    })
    const db = database({
      email_builds: [{ id: 'b1', error_code: 'day_passed' }]
    })
    const result = await readCalendar(
      db,
      reader,
      JSON.stringify({ from: '2026-12-20', days: 45 }),
      now
    )
    expect(m.calendar).toHaveBeenCalledWith(
      db,
      {
        tenantId: reader.tenant,
        userId: reader.actor,
        timezone: reader.timezone
      },
      ['2026-12', '2027-01', '2027-02'],
      { worker: true, privateWork: false }
    )
    expect(calls).toContainEqual(['email_builds', 'in', 'id', ['b1']])
    expect(calls).toContainEqual([
      'email_builds',
      'eq',
      'tenant_id',
      reader.tenant
    ])
    expect(result).toMatchObject({
      items: [
        { status: 'stopped, needs him', reason: expect.stringMatching(/day/) },
        { status: expect.stringMatching(/^UNKNOWN/) }
      ],
      note: expect.stringMatching(/could not be read/)
    })
  })

  it('reads the next 14 days for loose words, and explains a wrong period', async () => {
    expect(
      await readCalendar(database(), reader, 'this week', now)
    ).toMatchObject({ period: { from: '2026-12-29', to: '2027-01-11' } })
    expect(
      await readCalendar(database(), reader, '{"days": 900}', now)
    ).toHaveProperty('error')
  })
})

describe('the customers for Ask GROS', () => {
  const insights = buildInsights(sampleCustomerData(now))!
  it('gives groups, spend and sizes, and no person', () => {
    const report = customerReport(insights) as Record<string, unknown>
    expect(report).toMatchObject({
      customers: insights.headline.customers,
      came_back_for_a_second_order: expect.stringMatching(/%$/)
    })
    expect((report.groups as unknown[]).length).toBe(insights.groups.length)
    expect(JSON.stringify(report).length).toBeLessThan(9500)
    expect(JSON.stringify(report)).not.toContain('sample-')
  })
  it('says there are no orders to judge instead of showing zeros', () => {
    const report = customerReport({
      v: 1,
      empty: true,
      readAt: '2026-12-28T00:00:00Z',
      segments: [],
      lists: [{ id: 'L', name: 'Newsletter', people: 50 }]
    })
    expect(report).not.toHaveProperty('customers')
    expect(report.lists).toEqual([{ name: 'Newsletter', people: 50 }])
  })
  it('says a list or segment read that failed is unknown, not none', () => {
    const report = customerReport({ ...insights, segments: null, lists: null })
    expect(report.lists).toMatch(/unknown/)
    expect(report.segments).toMatch(/unknown/)
  })
  it('reads this workspace only; not read yet is unknown, a failed read is an error', async () => {
    expect(
      await readCustomers(
        database({ customer_insights: { insights: null } }),
        reader
      )
    ).toMatchObject({ error: expect.any(String), open: '/audiences' })
    expect(calls).toContainEqual([
      'customer_insights',
      'eq',
      'tenant_id',
      reader.tenant
    ])
    await expect(
      readCustomers(database({}, { code: 'x' }), reader)
    ).rejects.toThrow('customers_unavailable')
    expect(
      await readCustomers(
        database({ customer_insights: { insights, failure: 'timeout' } }),
        reader
      )
    ).toMatchObject({ warning: expect.any(String), currency: 'USD' })
  })
})

describe('what GROS needs, for Ask GROS', () => {
  it('puts what stops his emails first, with its page, and keeps unread apart', () => {
    const facts = {
      klaviyo: { state: 'broken', chatEnded: false },
      offerLimit: { percent: null }
    } as unknown as NeedFacts
    const needs = evaluateNeeds(facts, now)
    const report = statusReport(needs)
    const broken = needs.filter((n) => n.state === 'needs_you' && !n.unread)
    expect(report.needs_him.map((n) => n.what)).toEqual(
      broken.map((n) => n.label)
    )
    expect(report.could_not_be_checked).toEqual(
      needs.filter((n) => n.unread).map((n) => n.label)
    )
    expect(report.ready).not.toContain(
      expect.stringMatching(report.could_not_be_checked[0] ?? 'none')
    )
  })
})

describe('the saved reads as tools', () => {
  const tool = (name: 'calendar' | 'learned' | 'sent_emails') => ({
    name,
    question: null,
    id: null
  })
  it('runs for the person of this turn, and never without knowing who asks', async () => {
    m.learned.mockResolvedValue([
      {
        kind: 'dont',
        rule: 'Never say cheap',
        why: '',
        source: 'owner_edit',
        created_at: '2026-12-01T00:00:00Z',
        pinned: true
      }
    ])
    const db = database()
    const tools = databaseGrosTools(db, reader.tenant, {
      actor: reader.actor,
      timezone: reader.timezone
    })
    expect(await tools.execute(tool('learned'))).toMatchObject({
      label: 'What GROS learned',
      data: {
        rules: [{ kind: 'do not', rule: 'Never say cheap', pinned: true }]
      }
    })
    const nobody = databaseGrosTools(db, reader.tenant)
    expect((await nobody.execute(tool('calendar'))).data).toHaveProperty(
      'error'
    )
    expect(m.calendar).not.toHaveBeenCalled()
  })
  it('gives the rules the owner set himself apart from what GROS learned', async () => {
    m.learned.mockResolvedValue([])
    const own = (rows: unknown, error: unknown = null) =>
      databaseGrosTools(
        database({ agent_memory_rules: rows }, error),
        reader.tenant,
        { actor: reader.actor }
      ).execute(tool('learned'))
    expect(
      (await own([{ id: '1', kind: 'dont', rule: 'Never say “cheap”.' }])).data
    ).toMatchObject({
      owner_rules: [{ kind: 'do not', rule: 'Never say “cheap”.' }],
      rules: []
    })
    expect(calls).toContainEqual([
      'agent_memory_rules',
      'eq',
      'tenant_id',
      reader.tenant
    ])
    // A read that failed is unknown, never "you set no rules".
    expect((await own(null, { code: '500' })).data).toMatchObject({
      owner_rules: 'not read, unknown'
    })
  })
  it('keeps the most rules an owner can have inside the tool limit', async () => {
    m.learned.mockResolvedValue([])
    const rows = Array.from({ length: 40 }, (_, i) => ({
      id: String(i),
      kind: 'do',
      rule: 'r'.repeat(300)
    }))
    const { data } = await databaseGrosTools(
      database({ agent_memory_rules: rows }),
      reader.tenant,
      { actor: reader.actor }
    ).execute(tool('learned'))
    const read = data as {
      owner_rules: unknown[]
      owner_rules_left_out: number
    }
    expect(read.owner_rules.length).toBeGreaterThan(20)
    expect(read.owner_rules.length + read.owner_rules_left_out).toBe(40)
  })
  it('keeps many learned rules inside the tool limit and counts the rest', async () => {
    m.learned.mockResolvedValue(
      Array.from({ length: 30 }, () => ({
        kind: 'do',
        rule: 'r'.repeat(300),
        why: 'w'.repeat(300),
        source: 'owner_edit',
        created_at: '2026-12-01T00:00:00Z',
        pinned: false
      }))
    )
    const tools = databaseGrosTools(database(), reader.tenant, {
      actor: reader.actor
    })
    const data = (await tools.execute(tool('learned'))).data as {
      rules: unknown[]
      left_out: number
    }
    expect(data.rules.length).toBeGreaterThan(10)
    expect(data.rules.length + data.left_out).toBe(30)
  })
  it('never passes sample history off as his own results', async () => {
    m.history.mockResolvedValue({ live: false, history: {} })
    const tools = databaseGrosTools(database(), reader.tenant, {
      actor: reader.actor
    })
    expect((await tools.execute(tool('sent_emails'))).data).toMatchObject({
      error: expect.stringMatching(/not zero/)
    })
  })
})
