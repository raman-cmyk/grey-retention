import type { AudiencesView } from '@/features/audiences/read-model'
import { audienceCampaignHref } from '@/features/audiences/campaign-intent'
import { campaignSuggestions } from '@/features/audiences/suggestions'

const dayMs = 24 * 3600000

export type CampaignOpportunity = {
  key: string
  name: string
  /** Who is in it, in plain words. */
  rule: string
  people: number
  /** Why now, with the store's own numbers. */
  why: string
  /** What kind of email fits these people. */
  send: string
  href: string
  /**
   * The read's own words about money ("They have spent $900 with you").
   * Never added up: the groups overlap.
   */
  money: string | null
}

export type CampaignOpportunities = {
  /** `connect`: no live store. `reconnect`: the saved key stopped working. */
  state: 'ready' | 'reading' | 'connect' | 'reconnect' | 'unavailable'
  opportunities: CampaignOpportunity[]
  /** The orders the numbers come from; null when there were none. */
  source: { orders: number; from: string; complete: boolean } | null
  readAt: string | null
  /** The numbers are over a day old: update them before acting on them. */
  stale: boolean
  /** What went wrong, in the owner's words. */
  problem: string | null
  retry: boolean
  /** A newer read is under way. */
  refreshing: boolean
}

export function campaignOpportunities(
  view: AudiencesView,
  now = Date.now()
): CampaignOpportunities {
  const none: CampaignOpportunities = {
    state: 'unavailable',
    opportunities: [],
    source: null,
    readAt: null,
    stale: false,
    problem: null,
    retry: false,
    refreshing: false
  }
  if (view.state === 'reading')
    return { ...none, state: 'reading', refreshing: true }
  if (view.state === 'reconnect') return { ...none, state: 'reconnect' }
  if (view.state === 'unavailable')
    return { ...none, problem: view.reason, retry: view.retry }
  // Made-up numbers are never shown as this store's customers.
  if (view.state === 'not_connected' || view.sample)
    return { ...none, state: 'connect' }
  const i = view.insights
  const age = now - Date.parse(i.readAt)
  const read = {
    ...none,
    state: 'ready' as const,
    readAt: i.readAt,
    stale: !(age <= dayMs),
    problem: view.stale ?? null,
    retry: Boolean(view.stale),
    refreshing: view.refreshing
  }
  if ('empty' in i) return read
  return {
    ...read,
    // A big store's older orders do not all fit in one read, so a partial
    // read is said plainly beside the numbers and never blocks the work: the
    // real Klaviyo segment is still checked before anyone gets the email.
    source: {
      orders: i.window.orders,
      from: i.window.from,
      complete: i.window.complete
    },
    opportunities: i.tryIdeas.map((idea) => ({
      key: idea.key,
      name: idea.name,
      rule: idea.rule,
      people: idea.people,
      why: idea.why,
      send:
        campaignSuggestions[idea.key]?.label ??
        'Create a campaign for this audience',
      href: audienceCampaignHref(`idea:${idea.key}`),
      money: idea.value?.words ?? null
    }))
  }
}
