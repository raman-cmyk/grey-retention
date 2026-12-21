import type { Metadata, Route } from 'next'
import { AppPage } from '@/components/gros/nav'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { FollowCampaignBrand } from '@/features/campaign-workspace/follow-brand'
import { monthValue } from '@/features/campaign-workspace/contracts'
import {
  prepareInspiration,
  selectionOf
} from '@/features/competitors/inspiration/read-model'
import { storeToday } from '@/features/plan/strategy/load'
import '@/app/styles/campaigns.css'
import '@/app/styles/campaigns-reference.css'

export const metadata: Metadata = { title: 'Follow a brand' }

export default async function FollowCampaignBrandPage({
  searchParams
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const [context, params] = await Promise.all([
    requireRequestContext('client'),
    searchParams
  ])
  const month = monthValue(params.month, storeToday(context.timezone))
  const back =
    `/plan?month=${month}${params.view === 'list' ? '&view=list' : ''}` as Route
  if (context.tenantRole !== 'owner')
    return (
      <AppPage current="plan" title="Follow a brand">
        <p>Only this workspace’s owner can follow a brand.</p>
      </AppPage>
    )
  const { view, emails } = await prepareInspiration(
    context,
    selectionOf({ source: 'niche' })
  )
  return (
    <div className="campaign-page">
      <AppPage current="plan" title="Follow a brand" hideHeading>
        <FollowCampaignBrand back={back} view={view} emails={await emails} />
      </AppPage>
    </div>
  )
}
