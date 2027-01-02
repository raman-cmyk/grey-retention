import type { CampaignCard } from '@/features/campaign-workspace/contracts'
import { plainSubject } from '@/lib/plain-subject'

export type Performance = {
  campaigns: number
  /** null: Klaviyo reported none of it yet. */
  revenue: number | null
  orders: number | null
  recipients: number | null
  /** Of everyone who got one of these emails; 0 to 1. */
  openRate: number | null
  currency: string | null
  recent: {
    id: string
    title: string
    date: string
    revenue: number | null
    href: string
  }[]
}
export type HomeDashboardView = {
  /** null: it could not be read. */
  performance: Performance | null
}

/**
 * The emails of the last 30 days, as the calendar has them: made by GROS or
 * in Klaviyo. So Home never says "nothing was sent" beside a sent campaign.
 */
export function campaignPerformance(
  cards: readonly CampaignCard[],
  from: string,
  today: string
): Performance {
  const sent = cards
    .filter(
      (c) =>
        c.state === 'sent' &&
        c.channel !== 'sms' &&
        !!c.date &&
        c.date >= from &&
        c.date <= today
    )
    .sort((a, b) =>
      `${b.date}${b.time ?? ''}`.localeCompare(`${a.date}${a.time ?? ''}`)
    )
  const sum = (key: 'revenue' | 'orders' | 'recipients') => {
    const known = sent.flatMap((c) => c.results?.[key] ?? [])
    return known.length ? known.reduce((a, b) => a + b, 0) : null
  }
  const opened = sent.flatMap((c) =>
    c.results?.openRate != null && c.results.recipients
      ? [{ rate: c.results.openRate, people: c.results.recipients }]
      : []
  )
  const people = opened.reduce((a, b) => a + b.people, 0)
  return {
    campaigns: sent.length,
    revenue: sum('revenue'),
    orders: sum('orders'),
    recipients: sum('recipients'),
    openRate: people
      ? opened.reduce((a, b) => a + b.rate * b.people, 0) / people
      : null,
    currency: sent.find((c) => c.results?.currency)?.results?.currency ?? null,
    recent: sent.slice(0, 3).map((c) => ({
      id: c.id,
      title: plainSubject(c.subject ?? c.title),
      date: c.date!,
      revenue: c.results?.revenue ?? null,
      href: c.href
    }))
  }
}
