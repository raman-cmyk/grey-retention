/**
 * AUD-INSIGHTS-001: what the Audiences page tells a brand owner about his
 * customers, worked out in code from what Klaviyo holds: Placed Order
 * events (each with its customer's Klaviyo id), Clicked Email events,
 * Refunded Order events and the account's segments and lists.
 *
 * Pure, for tests. Customer ids stay inside this function: what it returns
 * (and what is stored) is counts, shares and money only, never a person.
 * Nothing here is invented: a number that cannot be worked out is null and
 * the page says so; an idea whose data is missing is left out.
 */

import type { JourneyEvents } from '@/features/journey/people'
import type { BillCheck } from './bill-check'

export type RawOrder = {
  /** Klaviyo's id of the customer (used here only, never stored). */
  profile: string
  /** Milliseconds. */
  at: number
  value: number
  /** Product names, as the store sends them. */
  items: string[]
  /** A discount code was used; null when the store does not say. */
  discounted: boolean | null
}
export type RawEvent = { profile: string; at: number }
export type RawSegment = {
  id: string
  name: string
  people: number | null
  active: boolean
  starred: boolean
}
export type RawList = { id: string; name: string; people: number | null }

export type CustomerData = {
  now: number
  currency: string | null
  /** Placed Order events read, newest first or in any order. */
  orders: RawOrder[]
  /** Every order of the window was read (false: stopped at a page cap). */
  ordersComplete: boolean
  /** The days of orders asked for. */
  windowDays: number
  /** Clicked Email events, or null when the store has no such metric. */
  clicks: RawEvent[] | null
  clicksComplete: boolean
  clickDays: number
  /** Refunded Order events, or null when the store has none. */
  refunds: RawEvent[] | null
  segments: RawSegment[] | null
  lists: RawList[] | null
  /** AUD-HOME-002: the Klaviyo bill check, kept as read (not used here). */
  bill?: BillCheck
  /** FLOW-112: for the group sizes on the Flows page (not used here). */
  journey?: JourneyEvents
}

export type Bar = { label: string; customers: number }

export type GroupKey =
  'champions' | 'loyal' | 'new' | 'cooling' | 'at_risk' | 'fading' | 'lost'

export type CustomerGroup = {
  key: GroupKey
  name: string
  rule: string
  customers: number
  /** Share of customers, 0 to 1. */
  share: number
  /** Share of the period's revenue, 0 to 1. */
  revenueShare: number
  avgSpend: number
}

export type Cohort = {
  /** YYYY-MM of the first order. */
  month: string
  customers: number
  /** Share back for a second order within 30, 60 … 180 days; null: too soon. */
  back: (number | null)[]
}

export type SegmentIdea = {
  key: string
  name: string
  /** Why, with the store's own numbers. */
  why: string
  /** Who is in it, in plain words (how to build it in Klaviyo). */
  rule: string
  people: number
  /** Money worth naming: an estimate or what these people spent. */
  value: { amount: number; words: string } | null
  /** A segment in Klaviyo whose name suggests the store already has it. */
  existing: string | null
}

export type CustomerInsights = {
  v: 1
  readAt: string
  currency: string | null
  window: {
    /** ISO date of the oldest order covered. */
    from: string
    days: number
    orders: number
    complete: boolean
  }
  clicks: { from: string; complete: boolean } | null
  headline: {
    customers: number
    revenue: number
    repeatRate: number
    ltv: number
    aov: number
    ordersPerCustomer: number
    /** Median days from the first to the second order (null: too few). */
    daysToSecond: number | null
    repeatRevenueShare: number
  }
  /** P(2nd | 1st), P(3rd | 2nd), P(4th | 3rd); null when nobody got there. */
  ladder: (number | null)[]
  orderCounts: Bar[]
  secondOrderTiming: Bar[]
  groups: CustomerGroup[]
  cohorts: Cohort[]
  firstProducts: { name: string; customers: number; repeatRate: number }[]
  discounts: { shareOfOrders: number; firstOrderShare: number } | null
  overdue: { customers: number; spent: number }
  tryIdeas: SegmentIdea[]
  suppressIdeas: SegmentIdea[]
  segments: RawSegment[] | null
  lists: RawList[] | null
}

const dayMs = 86_400_000
/** Ideas and products below this many people are not worth a segment. */
export const minPeople = 5

const r2 = (n: number) => Math.round(n * 100) / 100
const r3 = (n: number) => Math.round(n * 1000) / 1000
const ratio = (a: number, b: number) => (b > 0 ? r3(a / b) : 0)
const sum = (ns: number[]) => ns.reduce((a, b) => a + b, 0)

/** The value at `p` (0 to 1) of sorted numbers (nearest rank). */
export function percentile(sorted: number[], p: number) {
  if (!sorted.length) return 0
  const i = Math.min(
    sorted.length - 1,
    Math.max(0, Math.ceil(p * sorted.length) - 1)
  )
  return sorted[i]!
}

type Customer = {
  orders: RawOrder[]
  first: number
  last: number
  spend: number
  /** Days since the last order. */
  recency: number
  /** Days from the first to the second order, or null. */
  toSecond: number | null
}

function customersOf(orders: RawOrder[], now: number): Customer[] {
  const by = new Map<string, RawOrder[]>()
  for (const o of orders) {
    if (!o.profile || !Number.isFinite(o.at) || o.at > now) continue
    const list = by.get(o.profile)
    if (list) list.push(o)
    else by.set(o.profile, [o])
  }
  return [...by.values()].map((list) => {
    list.sort((a, b) => a.at - b.at)
    const first = list[0]!.at
    const last = list[list.length - 1]!.at
    return {
      orders: list,
      first,
      last,
      spend: sum(list.map((o) => o.value)),
      recency: Math.floor((now - last) / dayMs),
      toSecond:
        list.length > 1 ? Math.floor((list[1]!.at - first) / dayMs) : null
    }
  })
}

const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10)
/** A day in words: "Jun 10, 2026". */
const dayText = (ms: number) =>
  new Date(ms).toLocaleDateString('en-US', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC'
  })
const monthKey = (ms: number) => new Date(ms).toISOString().slice(0, 7)

/** Words for money, in the store's currency (no currency: a plain number). */
export function money(amount: number, currency: string | null, whole = true) {
  const digits = whole ? 0 : 2
  try {
    if (currency)
      return new Intl.NumberFormat('en-US', {
        style: 'currency',
        currency,
        minimumFractionDigits: digits,
        maximumFractionDigits: digits
      }).format(amount)
  } catch {}
  return new Intl.NumberFormat('en-US', {
    maximumFractionDigits: digits
  }).format(amount)
}
export const pct = (share: number) => `${Math.round(share * 100)}%`
export const count = (n: number) => new Intl.NumberFormat('en-US').format(n)

const groupRules: {
  key: GroupKey
  name: string
  rule: string
  test: (c: Customer) => boolean
}[] = [
  {
    key: 'champions',
    name: 'Champions',
    rule: '3 or more orders, the last within 90 days',
    test: (c) => c.orders.length >= 3 && c.recency <= 90
  },
  {
    key: 'loyal',
    name: 'Loyal',
    rule: '2 or more orders, the last within 180 days',
    test: (c) => c.orders.length >= 2 && c.recency <= 180
  },
  {
    key: 'new',
    name: 'New',
    rule: 'First order in the last 60 days',
    test: (c) => c.orders.length === 1 && c.recency <= 60
  },
  {
    key: 'cooling',
    name: 'Cooling off',
    rule: 'One order, 2 to 6 months ago',
    test: (c) => c.orders.length === 1 && c.recency <= 180
  },
  {
    key: 'at_risk',
    name: 'At risk',
    rule: 'Repeat customers quiet for 6 to 12 months',
    test: (c) => c.orders.length >= 2 && c.recency <= 365
  },
  {
    key: 'fading',
    name: 'Fading',
    rule: 'One order, 6 to 12 months ago',
    test: (c) => c.orders.length === 1 && c.recency <= 365
  },
  {
    key: 'lost',
    name: 'Lost',
    rule: 'No order in over a year',
    test: () => true
  }
]

/** Words in a segment name that suggest the store already has the idea. */
const lookalikes: Record<string, string[]> = {
  due_second: [
    'second order',
    '2nd order',
    'one-time',
    'one time',
    'bought once',
    'single purchase',
    '1x buyer'
  ],
  third_order: [
    'third order',
    '3rd order',
    'two orders',
    '2 orders',
    '2x buyer'
  ],
  overdue: [
    'overdue',
    'lapsed',
    'lapsing',
    'win back',
    'winback',
    'win-back',
    'at risk',
    'churn'
  ],
  vip_quiet: [
    'vip',
    'top spend',
    'high value',
    'high-value',
    'big spend',
    'whale'
  ],
  clicked_not_bought: [
    'never purchased',
    'never bought',
    'no purchase',
    'non-buyer',
    'non buyer',
    'prospect',
    'not purchased'
  ],
  full_price: ['full price', 'full-price', 'no discount', 'never discount'],
  lost_one_time: ['sunset', 'unengaged', 'inactive', 'lost'],
  just_bought: [
    'recent purchas',
    'purchased recently',
    'bought recently',
    'recent buyer',
    'recent customer'
  ],
  refunders: ['refund', 'return'],
  code_only: ['discount', 'coupon', 'code', 'deal']
}

function existingFor(
  key: string,
  segments: RawSegment[] | null,
  extra: string[] = []
) {
  const words = [...(lookalikes[key] ?? []), ...extra].map((w) =>
    w.toLowerCase()
  )
  if (!segments || !words.length) return null
  return (
    segments.find((s) => {
      const name = s.name.toLowerCase()
      return words.some((w) => name.includes(w))
    })?.name ?? null
  )
}

const unengaged =
  /unengaged|not engaged|no engagement|inactive|sunset|cold|dormant/i

/** The insights from what was read. */
export function buildInsights(data: CustomerData): CustomerInsights | null {
  const now = data.now
  const all = customersOf(data.orders, now)
  if (!all.length) return null
  const valid = data.orders.filter((o) => o.profile && o.at <= now)
  const oldest = all.reduce((min, c) => Math.min(min, c.first), Infinity)
  const from = data.ordersComplete
    ? Math.min(oldest, now - data.windowDays * dayMs)
    : oldest
  const days = Math.max(1, Math.round((now - from) / dayMs))
  const cur = data.currency
  const revenue = sum(all.map((c) => c.spend))
  const repeaters = all.filter((c) => c.orders.length > 1)
  const gaps = repeaters.map((c) => c.toSecond!).sort((a, b) => a - b)
  const enoughGaps = gaps.length >= 10
  const repeatRate = ratio(repeaters.length, all.length)
  const aov = valid.length ? r2(revenue / valid.length) : 0

  const atLeast = (n: number) => all.filter((c) => c.orders.length >= n).length
  const ladder = [1, 2, 3].map((n) =>
    atLeast(n) ? ratio(atLeast(n + 1), atLeast(n)) : null
  )

  const orderCounts: Bar[] = [
    '1 order',
    '2 orders',
    '3 orders',
    '4 orders',
    '5 or more'
  ].map((label, i) => ({
    label,
    customers: all.filter((c) =>
      i === 4 ? c.orders.length >= 5 : c.orders.length === i + 1
    ).length
  }))

  const buckets: [string, number, number][] = [
    ['0–14 days', 0, 14],
    ['15–30', 15, 30],
    ['31–60', 31, 60],
    ['61–90', 61, 90],
    ['91–180', 91, 180],
    ['181+', 181, Infinity]
  ]
  const secondOrderTiming = buckets.map(([label, lo, hi]) => ({
    label,
    customers: gaps.filter((g) => g >= lo && g <= hi).length
  }))

  // Groups: each customer in the first group whose rule fits.
  const grouped = new Map<GroupKey, Customer[]>()
  for (const c of all) {
    const g = groupRules.find((rule) => rule.test(c))!
    grouped.set(g.key, [...(grouped.get(g.key) ?? []), c])
  }
  const groups = groupRules.map((g) => {
    const members = grouped.get(g.key) ?? []
    const spent = sum(members.map((c) => c.spend))
    return {
      key: g.key,
      name: g.name,
      rule: g.rule,
      customers: members.length,
      share: ratio(members.length, all.length),
      revenueShare: ratio(spent, revenue),
      avgSpend: members.length ? r2(spent / members.length) : 0
    }
  })

  // Cohorts: the last 12 calendar months whose start the window covers.
  const cohorts: Cohort[] = []
  const nowDate = new Date(now)
  for (let back = 11; back >= 0; back--) {
    const start = Date.UTC(
      nowDate.getUTCFullYear(),
      nowDate.getUTCMonth() - back,
      1
    )
    if (start < from) continue
    const end = Date.UTC(
      nowDate.getUTCFullYear(),
      nowDate.getUTCMonth() - back + 1,
      1
    )
    const members = all.filter((c) => c.first >= start && c.first < end)
    if (!members.length) continue
    cohorts.push({
      month: monthKey(start),
      customers: members.length,
      back: [1, 2, 3, 4, 5, 6].map((k) =>
        end + k * 30 * dayMs <= now
          ? ratio(
              members.filter((c) => c.toSecond !== null && c.toSecond <= k * 30)
                .length,
              members.length
            )
          : null
      )
    })
  }

  // First products: customers whose first order is 90+ days old.
  const settled = all.filter((c) => now - c.first >= 90 * dayMs)
  const byProduct = new Map<string, { customers: number; repeat: number }>()
  for (const c of settled)
    for (const name of new Set(c.orders[0]!.items)) {
      const p = byProduct.get(name) ?? { customers: 0, repeat: 0 }
      p.customers++
      if (c.orders.length > 1) p.repeat++
      byProduct.set(name, p)
    }
  const productFloor = Math.max(minPeople, Math.ceil(settled.length * 0.01))
  const firstProducts = [...byProduct.entries()]
    .filter(([, p]) => p.customers >= productFloor)
    .sort((a, b) => b[1].customers - a[1].customers)
    .slice(0, 8)
    .map(([name, p]) => ({
      name,
      customers: p.customers,
      repeatRate: ratio(p.repeat, p.customers)
    }))
    .sort((a, b) => b.repeatRate - a.repeatRate)

  const told = valid.filter((o) => o.discounted !== null)
  const discounts =
    told.length >= valid.length / 2 && told.some((o) => o.discounted)
      ? {
          shareOfOrders: ratio(
            told.filter((o) => o.discounted).length,
            told.length
          ),
          firstOrderShare: ratio(
            all.filter((c) => c.orders[0]!.discounted).length,
            all.filter((c) => c.orders[0]!.discounted !== null).length
          )
        }
      : null

  // Overdue regulars: well past their own usual gap between orders.
  const usualGap = (c: Customer) =>
    (c.last - c.first) / dayMs / (c.orders.length - 1)
  const overdueList = repeaters.filter(
    (c) => c.recency > Math.max(45, 1.5 * usualGap(c)) && c.recency <= 365
  )
  const overdue = {
    customers: overdueList.length,
    spent: r2(sum(overdueList.map((c) => c.spend)))
  }

  const clicksFrom = data.clicks
    ? data.clicksComplete || !data.clicks.length
      ? now - data.clickDays * dayMs
      : Math.min(...data.clicks.map((c) => c.at))
    : null
  const clickers = data.clicks
    ? new Set(data.clicks.map((c) => c.profile))
    : null

  const tryIdeas: SegmentIdea[] = []
  const suppressIdeas: SegmentIdea[] = []
  const segs = data.segments

  // 1. Due for a second order.
  {
    const lo = enoughGaps ? Math.max(7, percentile(gaps, 0.25)) : 30
    const hi = enoughGaps ? Math.max(lo + 14, percentile(gaps, 0.75)) : 60
    const people = all.filter(
      (c) => c.orders.length === 1 && c.recency >= lo && c.recency <= hi
    ).length
    if (people >= minPeople)
      tryIdeas.push({
        key: 'due_second',
        name: 'Due for a second order',
        why: enoughGaps
          ? `Half of your repeat customers come back between day ${lo} and day ${hi} after their first order. These people bought once, ${lo} to ${hi} days ago: right in that window.`
          : `These people bought once, ${lo} to ${hi} days ago, the usual time for a second order.`,
        rule: `Placed Order exactly once, between ${lo} and ${hi} days ago`,
        people,
        value: {
          amount: r2(people * repeatRate * aov),
          words: `About ${money(people * repeatRate * aov, cur)} if ${pct(repeatRate)} come back`
        },
        existing: existingFor('due_second', segs)
      })
  }

  // 2. Two orders: make it a habit.
  {
    const p3 = ladder[1]
    const people = all.filter(
      (c) => c.orders.length === 2 && c.recency <= 120
    ).length
    if (people >= minPeople && p3 !== null && ladder[0] !== null)
      tryIdeas.push({
        key: 'third_order',
        name: 'One more order to a habit',
        why: `Once someone has ordered twice, ${pct(p3)} order a third time (only ${pct(ladder[0])} go from one order to two). These people have ordered twice and are still warm.`,
        rule: 'Placed Order exactly twice, the last within 120 days',
        people,
        value: {
          amount: r2(people * p3 * aov),
          words: `About ${money(people * p3 * aov, cur)} if ${pct(p3)} order again`
        },
        existing: existingFor('third_order', segs)
      })
  }

  // 3. Overdue regulars.
  if (overdue.customers >= minPeople)
    tryIdeas.push({
      key: 'overdue',
      name: 'Regulars who are late',
      why: 'They ordered at least twice, and it has now been 1.5 times longer than their usual gap between orders. A reminder now comes before they forget you.',
      rule: 'Placed Order 2 or more times, last order later than usual (and within a year)',
      people: overdue.customers,
      value: {
        amount: overdue.spent,
        words: `They have spent ${money(overdue.spent, cur)} with you`
      },
      existing: existingFor('overdue', segs)
    })

  // 4. Big spenders gone quiet.
  {
    const spends = all.map((c) => c.spend).sort((a, b) => a - b)
    const top = percentile(spends, 0.9)
    const list = all.filter(
      (c) => c.spend >= top && c.recency > 90 && c.recency <= 365
    )
    if (list.length >= minPeople) {
      const spent = r2(sum(list.map((c) => c.spend)))
      tryIdeas.push({
        key: 'vip_quiet',
        name: 'Big spenders gone quiet',
        why: `Your top 10% of customers spent ${money(top, cur)} or more each. These ones have not ordered for 3 to 12 months: worth a personal note, not a sale email.`,
        rule: `Spent ${money(top, cur)} or more, no order in the last 90 days`,
        people: list.length,
        value: {
          amount: spent,
          words: `They have spent ${money(spent, cur)} with you`
        },
        existing: existingFor('vip_quiet', segs)
      })
    }
  }

  // 5. Clicked lately, never bought.
  if (data.clicks) {
    const buyers = new Set(all.map((c) => c.orders[0]!.profile))
    const recent = new Set(
      data.clicks.filter((c) => now - c.at <= 30 * dayMs).map((c) => c.profile)
    )
    const people = [...recent].filter((p) => !buyers.has(p)).length
    if (people >= minPeople)
      tryIdeas.push({
        key: 'clicked_not_bought',
        name: 'Interested, never bought',
        why: 'They clicked one of your emails in the last 30 days but have never placed an order. They are curious: a first-order reason (best sellers, reviews, a small welcome offer) fits them better than a general newsletter.',
        rule: 'Clicked Email in the last 30 days, never Placed Order',
        people,
        value: null,
        existing: existingFor('clicked_not_bought', segs)
      })
  }

  // 6. Full-price fans.
  if (discounts) {
    const list = repeaters.filter((c) =>
      c.orders.every((o) => o.discounted === false)
    )
    if (list.length >= minPeople) {
      const spent = r2(sum(list.map((c) => c.spend)))
      tryIdeas.push({
        key: 'full_price',
        name: 'Full-price fans',
        why: `${pct(discounts.shareOfOrders)} of your orders use a discount code, but these repeat customers never have. Send them new products and stories, not codes: you keep the margin.`,
        rule: 'Placed Order 2 or more times, never with a discount code',
        people: list.length,
        value: {
          amount: spent,
          words: `They have spent ${money(spent, cur)} at full price`
        },
        existing: existingFor('full_price', segs)
      })
    }
  }

  // 7. Bought A, next is usually B.
  {
    const pairs = new Map<string, number>()
    for (const c of repeaters) {
      const firstItems = new Set(c.orders[0]!.items)
      const later = new Set(c.orders.slice(1).flatMap((o) => o.items))
      for (const a of firstItems)
        for (const b of later)
          if (!firstItems.has(b))
            pairs.set(`${a}\u0000${b}`, (pairs.get(`${a}\u0000${b}`) ?? 0) + 1)
    }
    const best = [...pairs.entries()].sort((x, y) => y[1] - x[1])[0]
    if (best && best[1] >= minPeople) {
      const [a, b] = best[0].split('\u0000') as [string, string]
      const people = all.filter((c) => {
        const items = new Set(c.orders.flatMap((o) => o.items))
        return items.has(a) && !items.has(b)
      }).length
      if (people >= minPeople)
        tryIdeas.push({
          key: 'next_product',
          name: `Bought ${a}, not yet ${b}`,
          why: `When people who started with ${a} come back, ${b} is the most common thing they buy next (${count(best[1])} times). These people bought ${a} but never ${b}.`,
          rule: `Ordered ${a}, never ordered ${b}`,
          people,
          value: null,
          existing: existingFor('next_product', segs, [a])
        })
    }
  }

  // Suppress 1. One-time buyers long gone (and not clicking).
  {
    const list = all.filter(
      (c) =>
        c.orders.length === 1 &&
        c.recency > 365 &&
        (!clickers || !clickers.has(c.orders[0]!.profile))
    )
    if (list.length >= minPeople)
      suppressIdeas.push({
        key: 'lost_one_time',
        name: 'One-time buyers, long gone',
        why: clickers
          ? `They bought once, over a year ago, and have not clicked an email since ${dayText(clicksFrom!)}. Every campaign to them costs sends and drags your inbox placement down.`
          : 'They bought once, over a year ago, and never came back. Leaving them out of regular campaigns saves sends; a last win-back flow is the better place for them.',
        rule: clickers
          ? `Placed Order exactly once, over 365 days ago, no Clicked Email since ${dayText(clicksFrom!)}`
          : 'Placed Order exactly once, over 365 days ago',
        people: list.length,
        value: null,
        existing: existingFor('lost_one_time', segs)
      })
  }

  // Suppress 2. Just bought.
  {
    const people = all.filter((c) => c.recency <= 7).length
    if (people >= minPeople)
      suppressIdeas.push({
        key: 'just_bought',
        name: 'Ordered in the last 7 days',
        why: 'They just paid. A sale email this week can feel like a slap and invites refund requests. Leave them out of promotions until the order has arrived.',
        rule: 'Placed Order in the last 7 days',
        people,
        value: null,
        existing: existingFor('just_bought', segs)
      })
  }

  // Suppress 3. Serial refunders.
  if (data.refunds) {
    const by = new Map<string, number>()
    for (const r of data.refunds)
      by.set(r.profile, (by.get(r.profile) ?? 0) + 1)
    const people = [...by.values()].filter((n) => n >= 2).length
    if (people >= minPeople)
      suppressIdeas.push({
        key: 'refunders',
        name: 'Frequent refunders',
        why: 'They asked for 2 or more refunds. Pushing discounts at them often turns into more returns, not more profit.',
        rule: 'Refunded Order 2 or more times',
        people,
        value: null,
        existing: existingFor('refunders', segs)
      })
  }

  // Suppress 4. Only bought once, with a code, long ago.
  if (discounts) {
    const people = all.filter(
      (c) =>
        c.orders.length === 1 &&
        c.orders[0]!.discounted === true &&
        c.recency > 180
    ).length
    if (people >= minPeople)
      suppressIdeas.push({
        key: 'code_only',
        name: 'Came for a code, never came back',
        why: 'One order, with a discount code, over 6 months ago. Leave them out of full-price launches; only a strong offer brings them back.',
        rule: 'Placed Order exactly once, with a discount code, over 180 days ago',
        people,
        value: null,
        existing: existingFor('code_only', segs)
      })
  }

  // Suppress 5. A Klaviyo segment that already looks like the unengaged.
  for (const s of (segs ?? [])
    .filter((s) => unengaged.test(s.name) && (s.people ?? 0) >= minPeople)
    .slice(0, 2))
    suppressIdeas.push({
      key: `segment_${s.id}`,
      name: s.name,
      why: 'Your own Klaviyo segment, and its name says these people do not engage. Excluding it from campaigns is the quickest saving you already have.',
      rule: 'Exclude this segment from your campaigns',
      people: s.people!,
      value: null,
      existing: s.name
    })

  return {
    v: 1,
    readAt: new Date(now).toISOString(),
    currency: cur,
    window: {
      from: isoDay(from),
      days,
      orders: valid.length,
      complete: data.ordersComplete
    },
    clicks:
      clicksFrom !== null
        ? { from: isoDay(clicksFrom), complete: data.clicksComplete }
        : null,
    headline: {
      customers: all.length,
      revenue: r2(revenue),
      repeatRate,
      ltv: r2(revenue / all.length),
      aov,
      ordersPerCustomer: r2(valid.length / all.length),
      daysToSecond: enoughGaps ? percentile(gaps, 0.5) : null,
      repeatRevenueShare: ratio(sum(repeaters.map((c) => c.spend)), revenue)
    },
    ladder,
    orderCounts,
    secondOrderTiming,
    groups,
    cohorts,
    firstProducts,
    discounts,
    overdue,
    tryIdeas,
    suppressIdeas,
    segments: segs
      ? [...segs].sort(
          (a, b) =>
            Number(b.starred) - Number(a.starred) ||
            (b.people ?? -1) - (a.people ?? -1) ||
            a.name.localeCompare(b.name)
        )
      : null,
    lists: data.lists
      ? [...data.lists].sort(
          (a, b) =>
            (b.people ?? -1) - (a.people ?? -1) || a.name.localeCompare(b.name)
        )
      : null
  }
}
