'use server'
import { z } from 'zod'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { createClient } from '@/lib/supabase/server'
import { workRpc, workRecordSchema } from '@/features/gros/work-store'
import { draftCreationEnabled } from '@/features/gros/work-worker'
import { workPreview } from './work-preview'
import { replicaReview } from '@/features/email-replica/review'

export async function campaignWork(id: unknown) {
  const context = await requireRequestContext('client')
  const key = z.uuid().safeParse(id)
  if (!key.success)
    return { error: 'This saved draft is unavailable.' } as const
  const db = await createClient()
  if (!db) return { error: 'Sign in again to read your draft.' } as const
  const result = await workRpc(db)('gros_work_status', {
    t: context.tenantId,
    work: key.data
  })
  const work = workRecordSchema.safeParse(result.data)
  if (result.error || !work.success)
    return { error: 'This saved draft could not be read.' } as const
  return {
    work: work.data,
    preview: workPreview(work.data.proposal),
    reference: await replicaReview(db, context.tenantId, work.data),
    owner: context.tenantRole === 'owner',
    exportEnabled: draftCreationEnabled()
  } as const
}
