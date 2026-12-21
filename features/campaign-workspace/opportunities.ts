import type { AudiencesView } from '@/features/audiences/read-model'
import { audienceCampaignHref } from '@/features/audiences/campaign-intent'
export function campaignOpportunities(view: AudiencesView, now = Date.now()) {
  if (view.state !== 'ready')
    return {
      state: view.state,
      opportunities: [],
      readAt: null,
      warning:
        'reason' in view
          ? view.reason
          : 'Read your customer data from Audiences to find opportunities.'
    }
  if (view.sample)
    return {
      state: 'unavailable',
      opportunities: [],
      readAt: null,
      warning:
        'Connect live Klaviyo data to find opportunities for your customers.'
    }
  const i = view.insights
  if ('empty' in i)
    return {
      state: 'ready',
      opportunities: [],
      readAt: i.readAt,
      warning: 'No order history was available in the last read.'
    }
  const stale =
    !Number.isFinite(Date.parse(i.readAt)) ||
    now - Date.parse(i.readAt) > 24 * 3600000
  return {
    state: 'ready',
    readAt: i.readAt,
    warning:
      view.stale ??
      (stale
        ? 'These findings are over a day old. Refresh before acting on them.'
        : !i.window.complete
          ? 'This read is incomplete. Counts describe the available history.'
          : null),
    opportunities: i.tryIdeas.map((idea) => ({
      key: idea.key,
      name: idea.name,
      rule: idea.rule,
      people: idea.people,
      why: idea.why,
      href: audienceCampaignHref(`idea:${idea.key}`),
      // Historical spend is deliberately not presented as forecast revenue or added across overlapping groups.
      historicalValue: idea.value,
      currency: i.currency,
      category: ['overdue', 'due_second'].includes(idea.key)
        ? 'Win back'
        : idea.key === 'clicked_not_bought'
          ? 'First order'
          : idea.key === 'next_product'
            ? 'Cross-sell'
            : 'Loyalty',
      canBuild: !view.stale && !stale && i.window.complete
    }))
  }
}
export type CampaignOpportunities = ReturnType<typeof campaignOpportunities>
