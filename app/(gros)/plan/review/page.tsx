import type { Metadata, Route } from 'next'
import { AppPage } from '@/components/gros/nav'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { campaignPageData } from '@/features/campaign-workspace/data'
import { compareCampaigns } from '@/features/campaign-workspace/contracts'
import { CampaignReviewQueue } from '@/features/campaign-workspace/review-queue'
import '@/app/styles/campaigns.css'
import '@/app/styles/campaigns-reference.css'

export const metadata: Metadata = { title: 'Review campaigns' }

export default async function ReviewCampaignsPage() {
  const context = await requireRequestContext('client')
  const data = await campaignPageData(context, undefined)
  const cards = data.cards
    .filter(
      (card) =>
        card.state === 'scheduled' && card.date && card.date >= data.today
    )
    .sort(compareCampaigns)
  return (
    <div className="campaign-page">
      <AppPage current="plan" title="Review campaigns" hideHeading>
        <CampaignReviewQueue
          cards={cards}
          owner={data.owner}
          back={`/plan?month=${data.month}` as Route}
          storageKey={`campaign-review:${context.tenantId}:${context.userId}`}
          timezone={data.timezone}
          error={data.error}
        />
      </AppPage>
    </div>
  )
}
