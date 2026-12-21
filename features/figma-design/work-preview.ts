import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import type { WorkRecord } from '@/features/gros/work-store'
import { workPreview } from '@/features/campaign-workspace/work-preview'
import { originalPreviewHtml } from '@/features/competitors/inbox/original-preview-html'
import { previewFooterTags } from '@/features/email/blocks/klaviyo-tags'
import { htmlToText } from '@/features/email/generation/html'
import { figmaTable, figmaReceiptSchema } from './jobs'
/** RLS and the saved source turn bind this preview; no caller-supplied Figma/job URL is trusted. */
export async function savedFigmaPreview(
  db: SupabaseClient<Database>,
  tenant: string,
  work: WorkRecord
) {
  const fallback = workPreview(work.proposal)
  if (work.revision !== 1 || work.proposal.kind !== 'email') return fallback
  const item = await db
    .from('gros_work_items')
    .select('source_turn,actor_id')
    .eq('tenant_id', tenant)
    .eq('id', work.id)
    .maybeSingle()
  if (item.error || !item.data) return fallback
  const job = await figmaTable(db)
    .select('*')
    .eq('tenant_id', tenant)
    .eq('actor_id', item.data.actor_id)
    .eq('consumer_kind', 'chat')
    .eq('consumer_id', item.data.source_turn)
    .eq('consumer_revision', 1)
    .eq('state', 'ready')
    .maybeSingle()
  if (job.error || !job.data) return fallback
  const receipt = figmaReceiptSchema.safeParse(job.data.result)
  if (!receipt.success || !fallback) return fallback
  return {
    ...fallback,
    subject: receipt.data.draft.subject,
    html: originalPreviewHtml(previewFooterTags(receipt.data.draft.html, null)),
    text: htmlToText(receipt.data.draft.html)
  }
}
