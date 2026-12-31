import { audiencesReadModel } from '@/features/audiences/read-model'
import { resolveAudienceIntent } from '@/features/audiences/campaign-intent'
import type { Metadata } from 'next'
import { z } from 'zod'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { needsAngles } from '@/features/angles/page-model'
import { campaignPageData } from '@/features/campaign-workspace/data'
import { CampaignScreen } from '@/features/campaign-workspace/screen'
import { campaignOpeningReference } from '@/features/campaign-workspace/reference-layout'
import {
  creationMode,
  sequencePurpose
} from '@/features/campaign-workspace/creation'
import { sequenceShelfData } from '@/features/campaign-workspace/sequence-cards-read'
import { askReadModel } from '@/features/gros/read-model'
import { validMessageCursor } from '@/features/gros/params'
import '@/app/styles/campaigns.css'
import '@/app/styles/campaigns-reference.css'
import '@/app/styles/sequence-cards.css'
import '@/app/styles/campaign-modals.css'
import '@/app/styles/month-plan.css'
import '@/app/styles/campaign-window.css'

export const metadata: Metadata = { title: 'Campaigns' }
export const maxDuration = 300
export default async function CampaignPage({
  searchParams
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const context = await requireRequestContext('client')
  const params = await searchParams
  const mode = creationMode.safeParse(params.mode)
  const canOpen =
    mode.success && (mode.data !== 'month' || context.tenantRole === 'owner')
  const purpose = sequencePurpose.safeParse(params.purpose)
  const reference = z.uuid().safeParse(params.reference)
  const setup = z.uuid().safeParse(params.setup)
  const day = z.iso.date().safeParse(params.day)
  const [data, chat, initialReference, sequences, approveAngles] =
    await Promise.all([
      campaignPageData(context, params.month, canOpen),
      canOpen
        ? askReadModel(context, {
            chat: params.chat,
            before: validMessageCursor(params.before)
          })
        : null,
      mode.data === 'single' &&
      context.tenantRole === 'owner' &&
      reference.success
        ? campaignOpeningReference(context.tenantId, reference.data).catch(
            () => null
          )
        : null,
      sequenceShelfData(context),
      needsAngles(context)
    ])
  const audienceKey = z.string().max(160).safeParse(params.audience)
  const audienceView =
    canOpen && audienceKey.success ? await audiencesReadModel(context) : null
  const audience =
    audienceKey.success && audienceView?.state === 'ready'
      ? resolveAudienceIntent(
          audienceView.insights,
          audienceView.sample,
          audienceKey.data
        )
      : null
  const picked = z.iso.date().safeParse(params.date)
  return (
    <CampaignScreen
      data={data}
      sequences={sequences.shelf}
      cardBrand={sequences.brand}
      chat={chat}
      initialView={params.view === 'list' ? 'list' : 'calendar'}
      initialDay={
        day.success && day.data.startsWith(data.month + '-') ? day.data : null
      }
      approveAngles={approveAngles}
      initialReference={initialReference}
      audienceProblem={
        params.audience !== undefined && !audience
          ? 'This audience is no longer available. Go back to Audiences and choose it again.'
          : undefined
      }
      initial={
        canOpen
          ? {
              mode: mode.data,
              date: picked.success ? picked.data : data.today,
              purpose: purpose.success ? purpose.data : undefined,
              reference: reference.success ? reference.data : undefined,
              audience: audience ?? undefined,
              chat: typeof params.chat === 'string' ? params.chat : undefined,
              setup:
                context.tenantRole === 'owner' && setup.success
                  ? setup.data
                  : undefined,
              gallery: params.gallery === '1' ? true : undefined,
              holiday: params.holiday === '1' ? true : undefined
            }
          : null
      }
    />
  )
}
