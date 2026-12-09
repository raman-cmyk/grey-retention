import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import { observerAllowed } from '@/features/competitors/inbox/observer-access'
import { originalPreviewHtml } from '@/features/competitors/inbox/original-preview-html'

/** Admin-only source examples. Customer library rows still contain geometry
 * alone. Current curation/removal rules are repeated before any source HTML. */
export async function blockExamples(
  db: SupabaseClient<Database>,
  ids: string[]
) {
  const out = new Map<string, string>()
  if (!ids.length) return out
  const source = await db
    .from('library_blocks')
    .select('id,geometry_message')
    .in('id', ids)
    .is('tenant_id', null)
  if (source.error) return out
  const messages = [
    ...new Set(
      (source.data ?? []).flatMap((b) =>
        b.geometry_message ? [b.geometry_message] : []
      )
    )
  ]
  if (!messages.length) return out
  const emails = await db
    .from('competitor_emails')
    .select('inbox_message_id,external_id,synthetic')
    .in('inbox_message_id', messages)
    .is('removed_at', null)
  if (emails.error) return out
  let allowed: typeof emails.data
  try {
    allowed = await observerAllowed(emails.data)
  } catch {
    return out
  }
  const permitted = new Set(allowed.map((e) => e.inbox_message_id))
  if (!permitted.size) return out
  const sections = await db
    .from('email_sections')
    .select('inbox_message_id,ordinal,html')
    .in(
      'inbox_message_id',
      [...permitted].filter((v): v is string => !!v)
    )
  if (sections.error) return out
  // Each lookup is bounded to the geometry message, avoiding the 1,000-row
  // cap when one popular block has thousands of source uses.
  await Promise.all(
    (source.data ?? []).map(async (b) => {
      if (!b.geometry_message || !permitted.has(b.geometry_message)) return
      const use = await db
        .from('library_block_sources')
        .select('ordinal')
        .eq('block_id', b.id)
        .eq('inbox_message_id', b.geometry_message)
        .order('ordinal')
        .limit(1)
        .maybeSingle()
      const section = sections.data.find(
        (s) =>
          s.inbox_message_id === b.geometry_message &&
          s.ordinal === use.data?.ordinal
      )
      if (!section || section.html.length > 200000) return
      const fragment = section.html.trim()
      const html = /^<tr[\s>]/i.test(fragment)
        ? `<table role="presentation" width="600" cellpadding="0" cellspacing="0"><tbody>${fragment}</tbody></table>`
        : /^<td[\s>]/i.test(fragment)
          ? `<table role="presentation" width="600"><tbody><tr>${fragment}</tr></tbody></table>`
          : fragment
      out.set(
        b.id,
        originalPreviewHtml(
          `<html><head><style>body{margin:0}table{border-collapse:collapse}img{max-width:100%}</style></head><body>${html}</body></html>`
        )
      )
    })
  )
  return out
}
