import { notFound } from 'next/navigation'
import { z } from 'zod'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { createClient } from '@/lib/supabase/server'
import { workRpc, workRecordSchema } from '@/features/gros/work-store'
import { WorkEditor } from '@/features/gros/work-editor'
import { draftCreationEnabled } from '@/features/gros/work-worker'
import type { Metadata } from 'next'
import { savedFigmaPreview } from '@/features/figma-design/work-preview'
import { replicaReview } from '@/features/email-replica/review'
export const metadata: Metadata = { title: 'Saved work draft' }
export const maxDuration = 120
export default async function WorkPage({
  params
}: {
  params: Promise<{ id: string }>
}) {
  const ctx = await requireRequestContext('client'),
    { id } = await params
  if (!z.uuid().safeParse(id).success) notFound()
  const db = await createClient()
  if (!db) throw new Error('Saved work is unavailable.')
  const r = await workRpc(db)('gros_work_status', { t: ctx.tenantId, work: id })
  if (r.error?.code === '42501') notFound()
  if (r.error) throw new Error('Saved work could not be read.')
  const work = workRecordSchema.safeParse(r.data)
  if (!work.success) throw new Error('Saved work could not be read.')
  return (
    <WorkEditor
      initial={work.data}
      preview={await savedFigmaPreview(db, ctx.tenantId, work.data)}
      reference={await replicaReview(db, ctx.tenantId, work.data)}
      owner={ctx.tenantRole === 'owner'}
      exportEnabled={draftCreationEnabled()}
    />
  )
}
