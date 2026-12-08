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
  const [data, chat] = await Promise.all([
    campaignPageData(context, params.month, mode.success),
    mode.success ? askReadModel(context, { chat: params.chat }) : null
  ])
  const picked = z.iso.date().safeParse(params.date)
  return (
    <CampaignScreen
      data={data}
      chat={chat}
      initial={
        mode.success
          ? {
              mode: mode.data,
              date: picked.success ? picked.data : data.today,
              purpose: purpose.success ? purpose.data : undefined,
              reference: reference.success ? reference.data : undefined,
              chat: typeof params.chat === 'string' ? params.chat : undefined
            }
          : null
      }
    />
  )
}
