import { audiencesReadModel } from '@/features/audiences/read-model'
import { resolveAudienceIntent } from '@/features/audiences/campaign-intent'
import type { Metadata } from 'next'
import { z } from 'zod'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { campaignPageData } from '@/features/campaign-workspace/data'
import { CampaignScreen } from '@/features/campaign-workspace/screen'
import {
  creationMode,
  sequencePurpose
} from '@/features/campaign-workspace/creation'
import { askReadModel } from '@/features/gros/read-model'
import { AutopilotPanel } from '@/features/autopilot/panel'
import { readAutopilot } from '@/features/autopilot/read'
import { SupabaseOfferSource } from '@/features/offers/source'
import { createClient } from '@/lib/supabase/server'
import '@/app/styles/campaigns.css'

export const metadata: Metadata = { title: 'Campaigns' }
export const maxDuration = 120
export default async function CampaignPage({
  searchParams
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const context = await requireRequestContext('client')
  const params = await searchParams
  const mode = creationMode.safeParse(params.mode)
  const purpose = sequencePurpose.safeParse(params.purpose)
  const reference = z.uuid().safeParse(params.reference)
  const db = await createClient()
  const [data, chat, autopilot, offers] = await Promise.all([
    campaignPageData(context, params.month, mode.success),
    mode.success ? askReadModel(context, { chat: params.chat }) : null,
    // AUD-AUTO-001: "Run my emails", its rules and Pause. A failed read
    // shows the panel's own error line; the page still opens.
    db ? readAutopilot(db, context.tenantId).catch(() => null) : null,
    db
      ? new SupabaseOfferSource(db).managed(context.tenantId).catch(() => null)
      : null
  ])
  const audienceKey = z.string().max(160).safeParse(params.audience)
  const audienceView =
    mode.success && audienceKey.success
      ? await audiencesReadModel(context)
      : null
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
      chat={chat}
      autopilot={
        <AutopilotPanel
          view={{
            owner: context.tenantRole === 'owner',
            autopilot,
            offers: offers
              ? {
                  maxDiscountPercent: offers.maxDiscountPercent,
                  revision: offers.revision
                }
              : null
          }}
        />
      }
      audienceProblem={
        params.audience !== undefined && !audience
          ? 'This audience is no longer available. Go back to Audiences and choose it again.'
          : undefined
      }
      initial={
        mode.success
          ? {
              mode: mode.data,
              date: picked.success ? picked.data : data.today,
              purpose: purpose.success ? purpose.data : undefined,
              reference: reference.success ? reference.data : undefined,
              audience: audience ?? undefined,
              chat: typeof params.chat === 'string' ? params.chat : undefined
            }
          : null
      }
    />
  )
}
