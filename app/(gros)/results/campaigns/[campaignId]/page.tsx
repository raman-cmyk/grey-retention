import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { AppPage } from '@/components/gros/nav'
import { NavigationLink as Link } from '@/components/gros/navigation-link'
import { requireRequestContext } from '@/features/auth/application/request-context'
import {
  CampaignProgress,
  SentCampaignDetails
} from '@/features/campaign-workspace/campaign-list'
import { campaignPageData } from '@/features/campaign-workspace/data'
import { CampaignPreview } from '@/features/campaign-workspace/preview'
import { campaignDetail } from '@/features/klaviyo-detail/detail'
import { CampaignScreen } from '@/features/klaviyo-detail/detail-screen'
import { klaviyoCampaignHref } from '@/features/klaviyo-detail/hrefs'
import '@/app/styles/campaigns.css'
import '@/app/styles/campaigns-reference.css'

export const metadata: Metadata = { title: 'Campaign' }

/** A Klaviyo campaign's own page under Results (UI-KLV). */
export default async function CampaignPage({
  params
}: {
  params: Promise<{ campaignId: string }>
}) {
  const { campaignId } = await params
  const context = await requireRequestContext('client')
  const view = await campaignDetail(context, campaignId)
  if (view.state !== 'ready') {
    const data = await campaignPageData(context, undefined)
    const card = data.cards.find(
      (entry) =>
        entry.state === 'sent' && entry.klaviyoCampaignId === campaignId
    )
    if (card) {
      const month = card.date?.slice(0, 7) ?? data.month
      return (
        <div className="campaign-page">
          <AppPage current="plan" title={card.title}>
            <section
              className="campaign-results-page"
              aria-label="Sent campaign"
            >
              <Link
                href={`/plan?month=${month}`}
                className="campaign-text-button"
              >
                Back to calendar
              </Link>
              <div className="campaign-results-content">
                <div>
                  {card.subject ? (
                    <p>
                      <strong>{card.subject}</strong>
                    </p>
                  ) : null}
                  {card.previewText ? <p>{card.previewText}</p> : null}
                  {card.date ? (
                    <p>
                      Sent{' '}
                      <time dateTime={card.date}>
                        {new Intl.DateTimeFormat('en-US', {
                          dateStyle: 'long',
                          timeZone: 'UTC'
                        }).format(new Date(card.date + 'T12:00:00Z'))}
                        {card.time ? ' at ' + card.time : ''}
                      </time>
                    </p>
                  ) : null}
                  <SentCampaignDetails card={card} linkToFullResults={false} />
                  <CampaignProgress card={card} />
                </div>
                {card.html || card.text ? (
                  <CampaignPreview
                    title={card.title}
                    channel={card.channel}
                    html={card.html}
                    text={card.text}
                    large
                  />
                ) : null}
              </div>
            </section>
          </AppPage>
        </div>
      )
    }
  }
  if (view.state === 'not_found') notFound()
  return (
    <CampaignScreen
      view={view}
      owner={context.tenantRole === 'owner'}
      href={klaviyoCampaignHref(campaignId)}
    />
  )
}
