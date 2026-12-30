import 'server-only'
import { z } from 'zod'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import { insightsDb } from '@/features/audiences/insights-db'
import {
  storedInsights,
  type StoredInsights
} from '@/features/audiences/stored'
import type { SegmentIdea } from '@/features/audiences/insights'
import { campaignCalendar } from '@/features/campaign-workspace/data'
import type { CampaignCard } from '@/features/campaign-workspace/contracts'
import { buildReason } from '@/features/email-build/failure-words'
import { readOwnerRules } from '@/features/brand-rules/store'
import { learnedRows, sourceWords } from '@/features/learned/read-model'
import { readNeeds } from '@/features/needs/read'
import type { Need } from '@/features/needs/registry'
import { readKlaviyoHistory } from '@/features/onboarding/history/read'
import { flowReport, sentEmailReport, sentQuery } from './sent-emails'

/**
 * GROS-SMART-001: what an owner asks about his own store, from records the
 * app already saved. No Klaviyo call and no AI cost. The worker has no row
 * rules, so every read names the workspace, and private work also names the
 * person who asked. A read that fails says so and is never "none".
 */
type Db = SupabaseClient<Database>
export type StoreReader = {
  tenant: string
  actor: string
  timezone: string
  /** The chat that asks; private work only goes into his private chat. */
  chat?: string
}

/** Below the 10,000 characters one tool result may take. */
export const maxChars = 9_000
const day = 86_400_000
const shift = (date: string, days: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * day)
    .toISOString()
    .slice(0, 10)

/** The question as JSON; an empty or loose one asks for the usual answer. */
export function toolQuery(question: string | null): unknown {
  try {
    const value: unknown = JSON.parse(question || '{}')
    return value && typeof value === 'object' && !Array.isArray(value)
      ? value
      : {}
  } catch {
    return {}
  }
}

export const today = (timezone: string, now: number) =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date(now))

const noHistory = {
  error:
    'Klaviyo’s sent emails were not read yet for this store. This is unknown, not zero. Klaviyo must be connected and read first.',
  title: 'Connections',
  open: '/settings?section=connections'
}

// ---- The calendar ---------------------------------------------------------

export const calendarQuery = z.object({
  from: z.iso.date().optional(),
  days: z.number().int().min(1).max(62).default(14)
})

const channels: Record<CampaignCard['channel'], string> = {
  email_design: 'designed email',
  email_text: 'text email',
  sms: 'SMS'
}
type Going =
  | 'sent'
  | 'scheduled'
  | 'finished_not_scheduled'
  | 'draft'
  | 'being_made'
  | 'stopped'
  | 'not_confirmed'
/** What each state means for "does it go out?", in words. */
const states: Record<CampaignCard['state'], [Going, string]> = {
  sent: ['sent', 'sent'],
  scheduled: ['scheduled', 'scheduled, goes out by itself'],
  ready: [
    'finished_not_scheduled',
    'finished, NOT scheduled: he must schedule it'
  ],
  draft: ['draft', 'draft or idea, NOT scheduled'],
  working: ['being_made', 'being made now, NOT scheduled'],
  failed: ['stopped', 'stopped, needs him']
}
/**
 * Labels of the Campaigns page for an email whose schedule Klaviyo has not
 * confirmed. It may go out, so it is never "stopped" or "not scheduled":
 * scheduling it again could send it twice.
 */
const unconfirmed: Record<string, string> = {
  'Checking schedule':
    'being scheduled in Klaviyo now; not confirmed yet, so it may already go out',
  'Pulling back':
    'being taken off the schedule in Klaviyo; not confirmed yet, so it can still go out',
  'Pulling back to delete':
    'being taken off the schedule to delete it; not confirmed yet, so it can still go out',
  'Check provider status':
    'UNKNOWN: Klaviyo did not confirm the last step. It may be scheduled or sent. He must look in Klaviyo before he schedules it again',
  'Needs review':
    'the last change of its schedule was refused; it may still be scheduled as before. He must open it and check Klaviyo before he schedules it again'
}
function going(card: CampaignCard, today: string): [Going, string] {
  if (card.klaviyoStatus)
    return card.klaviyoStatus === 'draft'
      ? ['draft', 'draft in Klaviyo, NOT scheduled']
      : ['draft', 'cancelled in Klaviyo']
  const open = card.statusLabel && unconfirmed[card.statusLabel]
  if (open && card.state !== 'sent') return ['not_confirmed', open]
  if (card.state === 'scheduled' && card.date !== null && card.date < today)
    return [
      'not_confirmed',
      'was scheduled for a day that has passed; not confirmed as sent yet'
    ]
  return states[card.state]
}

export function calendarReport(
  cards: readonly CampaignCard[],
  window: { from: string; days: number; today: string; timezone: string },
  reasons: ReadonlyMap<string, string> = new Map()
) {
  const to = shift(window.from, window.days - 1)
  const inside = cards
    .filter((c) => c.date !== null && c.date >= window.from && c.date <= to)
    .sort((a, b) =>
      `${a.date} ${a.time ?? '99'}`.localeCompare(`${b.date} ${b.time ?? '99'}`)
    )
  const undated = cards.filter(
    (c) => c.date === null && c.state !== 'sent' && c.state !== 'scheduled'
  )
  const item = (card: CampaignCard) => ({
    date: card.date,
    ...(card.time ? { time: card.time } : {}),
    title: card.title.slice(0, 90),
    ...(card.subject && card.subject !== card.title
      ? { subject: card.subject.slice(0, 120) }
      : {}),
    kind: card.formatUnknown
      ? 'email (text or designed: not known yet)'
      : channels[card.channel],
    status: going(card, window.today)[1],
    ...(card.statusLabel ? { detail: card.statusLabel } : {}),
    ...(reasons.has(card.id) ? { reason: reasons.get(card.id) } : {}),
    ...(card.audienceLabel
      ? { audience: card.audienceLabel.slice(0, 80) }
      : {}),
    ...(card.uses?.offerCode ? { code: card.uses.offerCode } : {}),
    // Only pages of this app; a Klaviyo address stays out.
    ...(/^\/(?!\/)/.test(card.href) && !card.href.startsWith('/gros?')
      ? { open: card.href }
      : {})
  })
  const count = (kind: Going) =>
    inside.filter((c) => going(c, window.today)[0] === kind).length
  const items = inside.map(item)
  const waiting = undated.slice(0, 8).map(item)
  const report = {
    period: { from: window.from, to, timezone: window.timezone },
    today: window.today,
    counts: {
      sent: count('sent'),
      scheduled: count('scheduled'),
      not_confirmed: count('not_confirmed'),
      finished_not_scheduled: count('finished_not_scheduled'),
      being_made: count('being_made'),
      stopped: count('stopped')
    },
    items,
    ...(waiting.length ? { without_a_date: waiting } : {}),
    left_out: 0
  }
  while (items.length && JSON.stringify(report).length > maxChars - 700) {
    items.pop()
    report.left_out++
  }
  return report
}

/** Only he can see this chat. Anything unclear counts as shared. */
export async function privateChat(db: Db, reader: StoreReader) {
  if (!reader.chat) return false
  const { data, error } = await db
    .from('conversations')
    .select('visibility,creator_id')
    .eq('tenant_id', reader.tenant)
    .eq('id', reader.chat)
    .maybeSingle()
  return (
    !error && data?.visibility === 'private' && data.creator_id === reader.actor
  )
}

export async function readCalendar(
  db: Db,
  reader: StoreReader,
  question: string | null,
  now = Date.now()
) {
  const query = calendarQuery.safeParse(toolQuery(question))
  if (!query.success)
    return {
      error:
        'Supply {from: YYYY-MM-DD, days: 1-62}, or null for the next 14 days.'
    }
  const day0 = today(reader.timezone, now)
  const from = query.data.from ?? day0
  const last = shift(from, query.data.days - 1)
  const months: string[] = []
  for (let date = from; date <= last; date = shift(date, 1))
    if (!months.includes(date.slice(0, 7))) months.push(date.slice(0, 7))
  const privateWork = await privateChat(db, reader)
  const { view, klaviyoRead } = await campaignCalendar(
    db,
    {
      tenantId: reader.tenant,
      userId: reader.actor,
      timezone: reader.timezone
    },
    months,
    { worker: true, privateWork }
  )
  // Only a build that failed itself has a reason there, not its delivery.
  const stopped = view.cards
    .filter(
      (c) =>
        going(c, day0)[0] === 'stopped' &&
        !c.statusLabel &&
        c.removal?.kind === 'build'
    )
    .map((c) => c.id)
  const reasons = new Map<string, string>()
  if (stopped.length) {
    const failed = await db
      .from('email_builds')
      .select('id,error_code')
      .eq('tenant_id', reader.tenant)
      .in('id', stopped.slice(0, 50))
    for (const row of failed.data ?? [])
      reasons.set(row.id, buildReason(row.error_code))
  }
  return {
    ...calendarReport(
      view.cards,
      {
        from,
        days: query.data.days,
        today: day0,
        timezone: reader.timezone
      },
      reasons
    ),
    note: [
      'The same calendar as the Campaigns page. Only "scheduled" goes out by itself. Automatic flow emails are not in it. Ideas kept only in a chat are not in it.',
      ...(klaviyoRead
        ? [
            view.klaviyoSync?.pulledAt
              ? `Klaviyo’s own campaigns were last read ${view.klaviyoSync.pulledAt}.`
              : 'Klaviyo’s own campaigns are from its last weekly read.'
          ]
        : [
            'Klaviyo’s own campaigns could not be read, so emails made or scheduled there can be missing. Say so.'
          ]),
      ...(privateWork
        ? []
        : [
            'Other people can see this chat, so his own unfinished work (designs, saved emails, SMS drafts, setups) is left out. Say that he finds it on Campaigns, or can ask in a private chat.'
          ]),
      ...(from < shift(day0, -90)
        ? [
            'The calendar goes back about a year at most. Nothing found in an older period means unknown, not that nothing was sent.'
          ]
        : []),
      ...(view.error
        ? ['Part of the calendar could not be read, so it can be incomplete.']
        : [])
    ].join(' ')
  }
}

// ---- What was sent, and the flows -----------------------------------------

export async function readSentEmails(
  db: Db,
  reader: StoreReader,
  question: string | null,
  now = Date.now()
) {
  const query = sentQuery.safeParse(toolQuery(question))
  if (!query.success)
    return {
      error:
        'Supply {from, to: YYYY-MM-DD, search: words, offer: true or false, sort: newest, oldest, revenue, per_recipient, open_rate, click_rate or unsubscribes, worst: true or false, limit: 1-15}. Every part is optional.'
    }
  const stored = await readKlaviyoHistory(db, reader.tenant)
  if (!stored?.live) return noHistory
  const report = sentEmailReport(stored.history, query.data, {
    today: today(reader.timezone, now),
    readAt: stored.readAt,
    complete: stored.complete
  })
  if ('error' in report) return report
  while (report.emails.length > 1 && JSON.stringify(report).length > maxChars)
    report.emails.pop()
  return report
}

export async function readFlowResults(db: Db, reader: StoreReader) {
  const stored = await readKlaviyoHistory(db, reader.tenant)
  if (!stored?.live) return noHistory
  const report = flowReport(stored.history, { readAt: stored.readAt })
  if ('error' in report) return report
  while (report.flows.length > 1 && JSON.stringify(report).length > maxChars)
    report.flows.pop()
  return report
}

// ---- The customers --------------------------------------------------------

const percent = (share: number) => `${Math.round(share * 1000) / 10}%`

const idea = (i: SegmentIdea) => ({
  name: i.name,
  why: i.why.slice(0, 220),
  who: i.rule.slice(0, 200),
  people: i.people,
  ...(i.value ? { value: `${i.value.amount} ${i.value.words}` } : {}),
  ...(i.existing ? { already_in_klaviyo: i.existing } : {})
})

const notRead = 'not read, unknown'

export function customerReport(stored: StoredInsights) {
  const named = <T extends { people: number | null }>(rows: T[]) =>
    [...rows].sort((a, b) => (b.people ?? -1) - (a.people ?? -1))
  const segments =
    stored.segments &&
    named(stored.segments)
      .slice(0, 20)
      .map((s) => ({
        name: s.name.slice(0, 80),
        people: s.people,
        ...(s.active ? {} : { inactive: true })
      }))
  const audiences = {
    segments: segments ?? notRead,
    lists: stored.lists
      ? named(stored.lists)
          .slice(0, 12)
          .map((l) => ({ name: l.name.slice(0, 80), people: l.people }))
      : notRead
  }
  if ('empty' in stored)
    return {
      read_at: stored.readAt,
      note: 'GROS found no orders in Klaviyo for this store. There can be none, or the read stopped before them, so what customers buy is unknown, not zero.',
      ...audiences
    }
  const h = stored.headline
  const report = {
    read_at: stored.readAt,
    currency: stored.currency,
    period: {
      orders_from: stored.window.from,
      days: stored.window.days,
      orders: stored.window.orders,
      complete: stored.window.complete
    },
    customers: h.customers,
    revenue: h.revenue,
    came_back_for_a_second_order: percent(h.repeatRate),
    revenue_from_repeat_customers: percent(h.repeatRevenueShare),
    average_spent_per_customer: h.ltv,
    average_order: h.aov,
    orders_per_customer: h.ordersPerCustomer,
    typical_days_to_second_order: h.daysToSecond,
    groups: stored.groups.map((g) => ({
      name: g.name,
      who: g.rule,
      customers: g.customers,
      share_of_customers: percent(g.share),
      share_of_revenue: percent(g.revenueShare),
      average_spent: g.avgSpend
    })),
    overdue_for_an_order: stored.overdue,
    first_products: stored.firstProducts.slice(0, 6).map((p) => ({
      name: p.name.slice(0, 90),
      customers: p.customers,
      came_back: percent(p.repeatRate)
    })),
    discounts: stored.discounts && {
      share_of_orders: percent(stored.discounts.shareOfOrders),
      share_of_first_orders: percent(stored.discounts.firstOrderShare)
    },
    segment_ideas: stored.tryIdeas.slice(0, 5).map(idea),
    better_left_out: stored.suppressIdeas.slice(0, 3).map(idea),
    ...audiences,
    note: `Counted from the orders in Klaviyo over the period, so average_spent_per_customer is what they spent in it, not a forecast.${stored.window.complete ? '' : ' Not every order of the period was read, so counts are lower bounds.'} null people: Klaviyo gave no size.`
  }
  while (
    segments &&
    segments.length > 5 &&
    JSON.stringify(report).length > maxChars
  )
    segments.pop()
  while (
    report.segment_ideas.length > 1 &&
    JSON.stringify(report).length > maxChars
  )
    report.segment_ideas.pop()
  return report
}

export async function readCustomers(db: Db, reader: StoreReader) {
  const { data, error } = await insightsDb(db)
    .from('customer_insights')
    .select('insights,failure,reading_since')
    .eq('tenant_id', reader.tenant)
    .maybeSingle()
  if (error) throw new Error('customers_unavailable')
  const stored = storedInsights(data?.insights)
  if (!stored)
    return {
      error: data?.reading_since
        ? 'GROS is reading the customers from Klaviyo right now. Unknown until that is done.'
        : 'The customers were not read from Klaviyo yet. Opening the Audiences page starts it. Unknown, not zero.',
      title: 'Audiences',
      open: '/audiences'
    }
  return {
    ...customerReport(stored),
    ...(data?.failure
      ? { warning: 'The newest read failed; these numbers are from read_at.' }
      : {})
  }
}

// ---- What is broken or missing --------------------------------------------

export function statusReport(needs: readonly Need[]) {
  const row = (need: Need) => ({
    what: need.label,
    now: need.detail,
    without_it: need.without,
    ...(need.stops.length && need.state === 'needs_you'
      ? { stops: need.stops }
      : {}),
    ...(need.fix
      ? {
          fix: need.fix.label,
          open: need.fix.href as string,
          ...(need.ownerOnly ? { only_the_owner_can: true } : {})
        }
      : {})
  })
  const of = (state: Need['state']) =>
    needs.filter((n) => n.state === state && !n.unread)
  return {
    needs_him: of('needs_you').map(row),
    works_with_a_stand_in: of('stand_in').map(row),
    being_read_now: of('checking').map((n) => n.label),
    ready: of('ready').map((n) => `${n.label}: ${n.detail}`.slice(0, 140)),
    could_not_be_checked: needs.filter((n) => n.unread).map((n) => n.label),
    note: 'needs_him comes first; the rest is optional. A stand-in keeps emails working. This is about setup, not about one email: for a stopped email read calendar.'
  }
}

export async function readStoreStatus(db: Db, reader: StoreReader) {
  return statusReport(await readNeeds(db, reader.tenant, { service: db }))
}

// ---- What GROS learned ----------------------------------------------------

export async function readLearned(
  db: Db,
  reader: StoreReader,
  now = Date.now()
) {
  const [rows, own] = await Promise.all([
    learnedRows(db, reader.tenant, new Date(now), 30),
    // BRAND-RULES-001: what he set himself is kept apart from what GROS learned.
    readOwnerRules(db, reader.tenant).catch(() => null)
  ])
  if (!rows) throw new Error('learned_unavailable')
  const ownerRules = (own ?? []).map((rule) => ({
    kind: rule.kind === 'do' ? 'do' : 'do not',
    rule: rule.rule
  }))
  const report = {
    owner_rules: own ? ownerRules : 'not read, unknown',
    owner_rules_left_out: 0,
    rules: rows.map((rule) => ({
      kind: rule.kind === 'do' ? 'do' : 'do not',
      rule: rule.rule.slice(0, 200),
      why: rule.why.slice(0, 160),
      from: sourceWords[rule.source as keyof typeof sourceWords] ?? 'Learned',
      since: rule.created_at.slice(0, 10),
      ...(rule.pinned ? { pinned: true } : {})
    })),
    left_out: 0,
    note: 'owner_rules: the hard rules the owner set himself, all of them on Brand, Do’s and don’ts, where he can change or remove one. rules: what GROS learned for this store, surest first; left_out more are on the Learned page, where the owner can pin or remove one.'
  }
  while (report.rules.length > 1 && JSON.stringify(report).length > maxChars) {
    report.rules.pop()
    report.left_out++
  }
  while (ownerRules.length > 1 && JSON.stringify(report).length > maxChars) {
    ownerRules.pop()
    report.owner_rules_left_out++
  }
  return report
}
