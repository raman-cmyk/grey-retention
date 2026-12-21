import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { z } from 'zod'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { createClient } from '@/lib/supabase/server'
import { ownReferenceCampaign } from '@/features/email-replica/campaign-store'
import { ReferenceCampaignPage } from '@/features/email-replica/campaign-page'
import '@/app/styles/campaigns-reference.css'
export const metadata: Metadata = { title: 'Campaign design' }
export const maxDuration = 300
export default async function CampaignDesignPage({
  params
}: {
  params: Promise<{ id: string }>
}) {
  const context = await requireRequestContext('client')
  const { id } = await params
  const db = await createClient()
  if (!db || !z.uuid().safeParse(id).success) notFound()
  try {
    await ownReferenceCampaign(db, context.tenantId, context.userId, id)
  } catch {
    notFound()
  }
  return <ReferenceCampaignPage id={id} />
}
