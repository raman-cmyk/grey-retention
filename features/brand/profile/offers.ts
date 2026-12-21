import {
  discoverOffers,
  type DiscoveredOffer
} from '@/features/plan/offers/discovery'
import type { StoredHistory } from '@/features/brand/onboarding/history/read'
import {
  attributionDays,
  minRecipients
} from '@/features/brand/onboarding/history/facts'

export type OfferFinding = {
  source: string
  topic: string
  statement: string
  value?: unknown
  evidence?: unknown
  created_at?: string
}
export type BrandOffer = DiscoveredOffer & {
  sources: {
    source: string
    url: string | null
    quote: string
    at: string | null
  }[]
  campaigns: number
  combined: number
  results: {
    campaigns: number
    recipients: number
    revenue: number
    orders: number | null
    rpr: number
  } | null
}
export type BrandOfferInventory = {
  offers: BrandOffer[]
  leading: string | null
  currency: string | null
  historyPartial: boolean
  historyAt: string | null
}

const object = (v: unknown): Record<string, unknown> =>
  v && typeof v === 'object' && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : {}
const time = (s: unknown) =>
  typeof s === 'string' && Number.isFinite(Date.parse(s)) ? s : null
const safeUrl = (v: unknown) => {
  if (typeof v !== 'string') return null
  try {
    const u = new URL(v)
    return u.protocol === 'https:' && !u.username && !u.password ? u.href : null
  } catch {
    return null
  }
}

/** Discovery never authorizes a discount. Results are observed campaign associations. */
export function brandOfferInventory(
  findings: readonly OfferFinding[],
  history: StoredHistory | null,
  now = Date.now()
): BrandOfferInventory {
  const groups = new Map<string, BrandOffer>()
  const byMessage = new Map<string, Map<string, DiscoveredOffer>>()
  const add = (
    offer: DiscoveredOffer,
    source: BrandOffer['sources'][number]
  ) => {
    const row = groups.get(offer.key) ?? {
      ...offer,
      sources: [],
      campaigns: 0,
      combined: 0,
      results: null
    }
    if (
      !row.sources.some(
        (s) =>
          s.source === source.source &&
          s.url === source.url &&
          s.quote === source.quote &&
          s.at === source.at
      )
    )
      row.sources.push(source)
    groups.set(row.key, row)
  }
  for (const f of findings) {
    if (
      !['promotion', 'free_shipping'].includes(f.topic) ||
      object(f.value).kind === 'never'
    )
      continue
    const evidence = object(f.evidence)
    const quote =
      typeof evidence.quote === 'string' ? evidence.quote : f.statement
    const unit = object(f.value).currency
    const detected = discoverOffers(
      quote,
      typeof unit === 'string' ? unit : undefined
    )
    const offers = detected.length
      ? detected
      : [
          {
            key: `${f.topic}|${f.statement.toLowerCase()}`,
            kind: String(object(f.value).kind ?? f.topic),
            label: f.statement,
            terms: f.statement,
            code: null,
            value: object(f.value)
          }
        ]
    const message =
      typeof evidence.ref === 'string'
        ? /^klaviyo:campaign:([A-Za-z0-9]{1,64})$/.exec(evidence.ref)?.[1]
        : null
    for (const o of offers) {
      add(o, {
        source: f.source,
        url: safeUrl(evidence.url),
        quote,
        at: time(f.created_at)
      })
      if (message && f.source === 'klaviyo_history') {
        const list = byMessage.get(message) ?? new Map()
        list.set(o.key, o)
        byMessage.set(message, list)
      }
    }
  }
  const eligible = new Map<
    string,
    {
      campaigns: number
      recipients: number
      revenue: number
      orders: number
      ordersKnown: boolean
    }
  >()
  const campaigns = new Set<string>()
  const messageSets = new Map<string, Set<string>>()
  for (const email of history?.history.sent ?? []) {
    const campaign = email.campaignId ?? email.id
    const ids = messageSets.get(campaign) ?? new Set<string>()
    ids.add(email.id)
    messageSets.set(campaign, ids)
  }
  for (const email of history?.history.sent ?? []) {
    const age = now - Date.parse(email.sentAt)
    if (!Number.isFinite(age) || age < 0 || age > 90 * 86400000) continue
    const offers = [
      ...(byMessage.get(email.id)?.values() ??
        discoverOffers(
          [email.subject, email.preview].filter(Boolean).join('\n'),
          history?.history.currency
        ))
    ]
    const campaign = email.campaignId ?? email.id
    if (campaigns.has(campaign)) continue
    campaigns.add(campaign)
    for (const o of offers) {
      add(o, {
        source: 'klaviyo_history',
        url: null,
        quote: o.terms,
        at: email.sentAt
      })
      const row = groups.get(o.key)!
      row.campaigns++
      if (offers.length > 1) row.combined++
      if (
        offers.length !== 1 ||
        messageSets.get(campaign)!.size > 1 ||
        email.abTest ||
        email.collecting ||
        age < attributionDays * 86400000 ||
        (email.recipients ?? 0) < minRecipients ||
        email.revenue === null
      )
        continue
      const total = eligible.get(o.key) ?? {
        campaigns: 0,
        recipients: 0,
        revenue: 0,
        orders: 0,
        ordersKnown: true
      }
      total.campaigns++
      total.recipients += email.recipients!
      total.revenue += email.revenue
      total.orders += email.orders ?? 0
      total.ordersKnown &&= email.orders !== null
      eligible.set(o.key, total)
    }
  }
  for (const [key, total] of eligible)
    groups.get(key)!.results = {
      campaigns: total.campaigns,
      recipients: total.recipients,
      revenue: total.revenue,
      orders: total.ordersKnown ? total.orders : null,
      rpr: total.revenue / total.recipients
    }
  const offers = [...groups.values()].sort(
    (a, b) =>
      (b.results?.rpr ?? -1) - (a.results?.rpr ?? -1) ||
      b.campaigns - a.campaigns ||
      a.label.localeCompare(b.label)
  )
  const contenders = offers.filter((o) => (o.results?.campaigns ?? 0) >= 3)
  const historyPartial =
    !!history &&
    (!history.complete ||
      history.state === 'paused' ||
      !history.history.parts.campaignReport)
  const leading =
    !historyPartial &&
    contenders.length >= 2 &&
    contenders[0]!.results!.rpr > 0 &&
    contenders[0]!.results!.rpr > contenders[1]!.results!.rpr
      ? contenders[0]!.key
      : null
  return {
    offers,
    leading,
    currency: history?.history.currency ?? null,
    historyPartial,
    historyAt: history?.readAt ?? null
  }
}
