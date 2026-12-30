import { z } from 'zod'
import {
  minRecipients,
  sendParts,
  windowRead,
  type HistorySnapshot,
  type SentEmail
} from '@/features/onboarding/history/facts'
import { localDateTime } from '@/lib/local-time'

/**
 * GROS-SMART-001: how the emails the store already sent did, counted in
 * code from the saved Klaviyo history, so Ask GROS can answer "how did last
 * month go?" or "what worked best?" without a paid analytics question.
 *
 * Pure. A result Klaviyo did not give is counted as unread, never as zero.
 */

const day = 86_400_000
const orders = [
  'newest',
  'oldest',
  'revenue',
  'per_recipient',
  'open_rate',
  'click_rate',
  'unsubscribes'
] as const

export const sentQuery = z.object({
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  /** Words of the subject or the campaign's name. */
  search: z.string().trim().max(100).optional(),
  offer: z.boolean().optional(),
  sort: z.enum(orders).default('newest'),
  /** Lowest first, for "what did badly?". */
  worst: z.boolean().default(false),
  limit: z.number().int().min(1).max(15).default(10)
})
export type SentQuery = z.infer<typeof sentQuery>

const shift = (date: string, days: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * day)
    .toISOString()
    .slice(0, 10)
const lastDay = (month: string) =>
  new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0))
    .toISOString()
    .slice(0, 10)
const cents = (n: number) => Math.round(n * 100) / 100
const percent = (n: number | null) =>
  n === null ? null : `${Math.round(n * 1000) / 10}%`

type Dated = { email: SentEmail; date: string; hour: number; weekday: string }

/** Totals of some emails; rates are over the recipients that were read. */
function totals(rows: readonly Dated[]) {
  const read = rows.filter(({ email }) => email.recipients !== null)
  const add = (pick: (e: SentEmail) => number | null) => {
    const known = read.filter(({ email }) => pick(email) !== null)
    return known.length
      ? {
          sum: known.reduce((n, { email }) => n + pick(email)!, 0),
          people: known.reduce((n, { email }) => n + email.recipients!, 0)
        }
      : null
  }
  const revenue = add((e) => e.revenue)
  const opens = add((e) => e.opens)
  const clicks = add((e) => e.clicks)
  const placed = add((e) => e.orders)
  const share = (part: { sum: number; people: number } | null) =>
    part && part.people ? percent(part.sum / part.people) : null
  return {
    emails: rows.length,
    ...(rows.length > read.length
      ? { emails_without_results: rows.length - read.length }
      : {}),
    recipients: read.length
      ? read.reduce((n, { email }) => n + email.recipients!, 0)
      : null,
    revenue: revenue && cents(revenue.sum),
    orders: placed?.sum ?? null,
    revenue_per_recipient:
      revenue && revenue.people ? cents(revenue.sum / revenue.people) : null,
    open_rate: share(opens),
    click_rate: share(clicks)
  }
}

/** Groups large enough to compare: finished emails to enough people. */
function compared(rows: readonly Dated[], key: (row: Dated) => string) {
  const groups = new Map<string, Dated[]>()
  for (const row of rows) {
    if (row.email.collecting || (row.email.recipients ?? 0) < minRecipients)
      continue
    groups.set(key(row), [...(groups.get(key(row)) ?? []), row])
  }
  return [...groups].map(([name, list]) => {
    const t = totals(list)
    return {
      name,
      emails: t.emails,
      revenue_per_recipient: t.revenue_per_recipient,
      open_rate: t.open_rate,
      click_rate: t.click_rate
    }
  })
}

const rank: Record<SentQuery['sort'], (e: SentEmail) => number | null> = {
  newest: (e) => Date.parse(e.sentAt),
  oldest: (e) => -Date.parse(e.sentAt),
  revenue: (e) => e.revenue,
  per_recipient: (e) => e.revenuePerRecipient,
  open_rate: (e) => e.openRate,
  click_rate: (e) => e.clickRate,
  unsubscribes: (e) => e.unsubscribeRate
}

export function sentEmailReport(
  history: HistorySnapshot,
  query: SentQuery,
  options: { today: string; readAt: string; complete: boolean }
) {
  const to = query.to ?? options.today
  const from = query.from ?? shift(to, -89)
  if (from > to)
    return { error: 'The first day is after the last day. Correct the period.' }
  const all: Dated[] = history.sent.map((email) => ({
    email,
    ...sendParts(email.sentAt, email.strategy, history.timezone)
  }))
  const words = query.search?.toLowerCase().split(/\s+/).filter(Boolean) ?? []
  const rows = all.filter(
    ({ email, date }) =>
      date >= from &&
      date <= to &&
      (query.offer === undefined || email.offer === query.offer) &&
      words.every((word) =>
        `${email.name ?? ''} ${email.subject ?? ''}`
          .toLowerCase()
          .includes(word)
      )
  )
  const byDate = query.sort === 'newest' || query.sort === 'oldest'
  const value = rank[query.sort]
  const ranked = rows
    // A ranking by a result only holds finished emails to enough people.
    .filter(
      ({ email }) =>
        byDate ||
        (value(email) !== null &&
          !email.collecting &&
          (email.recipients ?? 0) >= minRecipients)
    )
    .sort(
      (a, b) =>
        (value(b.email)! - value(a.email)!) * (query.worst && !byDate ? -1 : 1)
    )
  const months = [...new Set(rows.map((r) => r.date.slice(0, 7)))].sort()
  const oldest = all.map((r) => r.date).sort()[0]
  // The days the saved history really covers.
  const readOn = localDateTime(options.readAt, history.timezone).slice(0, 10)
  const full = options.complete && all.length < windowRead.sentCap
  const since = full ? shift(readOn, -windowRead.sentDays) : (oldest ?? readOn)
  return {
    period: { from, to, timezone: history.timezone },
    currency: history.currency,
    read_at: options.readAt,
    totals: totals(rows),
    by_month: months.slice(-13).map((month) => ({
      month,
      // Half of a month never reads as worse than a whole one.
      ...(from > `${month}-01` ||
      since > `${month}-01` ||
      to < lastDay(month) ||
      readOn <= lastDay(month)
        ? { only_part_of_this_month: true }
        : {}),
      ...totals(rows.filter((r) => r.date.startsWith(month)))
    })),
    emails: ranked.slice(0, query.limit).map(({ email, date, hour }) => ({
      sent: `${date} ${String(hour).padStart(2, '0')}:00`,
      title: (email.name ?? email.subject ?? 'Email').slice(0, 90),
      ...(email.subject ? { subject: email.subject.slice(0, 120) } : {}),
      offer: email.offer,
      recipients: email.recipients,
      revenue: email.revenue,
      orders: email.orders,
      revenue_per_recipient: email.revenuePerRecipient,
      open_rate: percent(email.openRate),
      click_rate: percent(email.clickRate),
      unsubscribe_rate: percent(email.unsubscribeRate),
      ...(email.collecting ? { still_collecting_orders: true } : {}),
      ...(email.campaignId
        ? { open: `/results/campaigns/${encodeURIComponent(email.campaignId)}` }
        : {})
    })),
    matching_emails: ranked.length,
    patterns: {
      offer_or_not: compared(rows, (r) =>
        r.email.offer ? 'speaks of an offer' : 'no offer in the subject'
      ),
      by_weekday: compared(rows, (r) => r.weekday),
      note: `Only finished emails to ${minRecipients} or more people. What happened, not proof of a cause; a group of one or two emails says little.`
    },
    usual: {
      emails_per_week: history.sendsPerWeek,
      send_time: history.usualSendTime
    },
    note: [
      'Campaign emails only, from the saved Klaviyo history of the last year (at most 300 emails). Revenue and orders are what Klaviyo credits to the email, not all store sales. Flows are in flow_results.',
      ...(oldest && oldest > from
        ? [`The oldest saved email is from ${oldest}.`]
        : []),
      ...(options.complete
        ? []
        : ['The last full read stopped early, so older emails can be missing.'])
    ].join(' ')
  }
}

/** The flows with their last 90 days, best earner first. */
export function flowReport(
  history: HistorySnapshot,
  options: { readAt: string }
) {
  if (!history.flowsRead)
    return {
      error:
        'Klaviyo did not let GROS read flows: the key has no Flows permission. Reconnect Klaviyo to add it.'
    }
  const flows = [...history.flows].sort(
    (a, b) => (b.revenue90d ?? -1) - (a.revenue90d ?? -1)
  )
  return {
    period: 'last 90 days before read_at',
    read_at: options.readAt,
    currency: history.currency,
    flows: flows.slice(0, 40).map((flow) => ({
      id: flow.id,
      name: flow.name.slice(0, 90),
      status: flow.status,
      trigger: flow.trigger,
      emails_delivered: flow.sends90d,
      orders: flow.orders90d,
      revenue: flow.revenue90d,
      open: `/journey/${flow.id}`
    })),
    total_flows: flows.length,
    note: 'null means Klaviyo gave no number, not zero. A flow that is draft or manual sends nothing. Revenue is what Klaviyo credits to the flow. For the messages inside one flow use flow_detail with its id.'
  }
}
