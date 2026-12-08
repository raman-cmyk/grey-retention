import type { ResultLine } from '@/features/klaviyo/results/read-model'
import type { Angle } from '@/features/competitors/inbox/facts'

export type AutomationBrand = {
  id: string
  name: string
  domain: string
  unavailable?: boolean
  emails: { id: string; subject: string; at: string; angle: Angle | null }[]
}

export type Performance = {
  campaigns: number
  measured: number
  revenue: number | null
  revenueCampaigns: number
  recipients: number | null
  clicks: number | null
  orders: number | null
  orderCampaigns: number
  complete: boolean
  recent: {
    id: string
    subject: string
    sentAt: string
    revenue: number | null
    clicks: number | null
  }[]
}

export type HomeDashboardView = {
  owner: boolean
  timezone: string
  brands: AutomationBrand[] | null
  performance: Performance | null
  currency: string | null
  /** The bounded read may omit older sends inside the reporting window. */
  capped: boolean
}

/** Only genuine, confirmed sends inside the trailing 30 days count. */
export function campaignPerformance(
  rows: readonly ResultLine[],
  now: Date
): Performance {
  const end = now.getTime()
  const start = end - 30 * 86_400_000
  const sent = rows
    .filter((r) => {
      const at = Date.parse(r.sentAt ?? '')
      return !r.sample && r.status === 'sent' && at >= start && at <= end
    })
    .sort((a, b) => Date.parse(b.sentAt!) - Date.parse(a.sentAt!))
  const measured = sent.flatMap((r) => (r.totals ? [r.totals] : []))
  const revenue = measured.flatMap((r) =>
    r.revenue === null ? [] : [r.revenue]
  )
  const orders = measured.flatMap((r) => (r.orders === null ? [] : [r.orders]))
  const sum = (values: number[]) => values.reduce((a, b) => a + b, 0)
  return {
    campaigns: sent.length,
    measured: measured.length,
    revenue: revenue.length ? Math.round(sum(revenue) * 100) / 100 : null,
    revenueCampaigns: revenue.length,
    recipients: measured.length ? sum(measured.map((r) => r.recipients)) : null,
    clicks: measured.length ? sum(measured.map((r) => r.clicks)) : null,
    orders: orders.length ? sum(orders) : null,
    orderCampaigns: orders.length,
    complete: sent.length > 0 && sent.every((r) => r.complete && r.totals),
    recent: sent.slice(0, 4).map((r) => ({
      id: r.buildId,
      subject: r.subject ?? 'Untitled email',
      sentAt: r.sentAt!,
      revenue: r.totals?.revenue ?? null,
      clicks: r.totals?.clicks ?? null
    }))
  }
}

export type AutomationMode = 'review' | 'auto'

export function automationBrief(brand: AutomationBrand, mode: AutomationMode) {
  // Leave room for the instructions and keep the entire draft below the
  // assistant's 5,000-character input limit, even with long source subjects.
  const clip = (value: string, max: number) =>
    value.length > max ? `${value.slice(0, max - 1)}…` : value
  const references: string[] = []
  for (const email of brand.emails) {
    const reference = `${JSON.stringify(clip(email.subject, 120))} [reference ${clip(email.id, 80)}]`
    if ([...references, reference].join('; ').length > 2800) break
    references.push(reference)
  }
  return [
    `Prepare campaign automation based on ${clip(brand.name, 160)} (${clip(brand.domain, 253)}).`,
    'Learn from what this brand sends: reverse-engineer its campaign strategy, timing, copy and design, then create original campaigns using our products, voice and approved offers. Handle the campaign choices and email formats automatically.',
    `Recent collected references: ${references.join('; ')}. Use the current authorized brand collection for additional references. Do not assume competitor performance or copy its content.`,
    mode === 'review'
      ? 'Sending preference: Review first. Present every generated campaign for my approval before sending.'
      : 'Sending preference: Auto-send. The intended automation should create and send campaigns using our saved brand, audience, offer and frequency rules once it is separately activated.',
    'Prepare the setup and identify any missing information or provider capability. This records a setup preference, not activation. Do not send campaigns or enable ongoing delivery from this request.'
  ].join('\n\n')
}
