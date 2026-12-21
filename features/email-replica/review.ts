import 'server-only'
import { z } from 'zod'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import { readReferenceOriginal } from '@/features/campaign-workspace/reference-layout'
import { originalPreviewHtml } from '@/features/competitors/inbox/original-preview-html'
import { createServiceClient } from '@/lib/supabase/service'
import {
  fileRpc,
  storedFileSchema,
  downloadGrosFile
} from '@/features/gros/file-store'

/** A source is disclosed only after the saved-work privacy check, and its
 * current follow/hide/curation or conversation-file check. */
export async function replicaReview(
  db: SupabaseClient<Database>,
  tenant: string,
  work: { chat: string; proposal: { content: string } }
) {
  const match = /^Reference: (library|attachment) ([0-9a-f-]{36})$/im.exec(
    work.proposal.content
  )
  if (!match || !z.uuid().safeParse(match[2]).success) return null
  try {
    if (match[1] === 'library') {
      const original = await readReferenceOriginal(
        createServiceClient() ?? db,
        tenant,
        match[2]!,
        Date.now()
      )
      return original
        ? { html: originalPreviewHtml(original.html), image: null }
        : null
    }
    const files = createServiceClient()
    if (!files) return null
    const result = await fileRpc(files)('gros_file_for_turn', {
      t: tenant,
      chat: work.chat,
      file: match[2]!
    })
    const row = storedFileSchema.safeParse(result.data)
    if (result.error || !row.success) return null
    if (row.data.mediaType.startsWith('image/')) {
      const signed = await files.storage
        .from('gros-chat-files')
        .createSignedUrl(row.data.path, 600)
      if (signed.error || !signed.data) return null
      return { html: null, image: signed.data.signedUrl }
    }
    if (row.data.mediaType === 'text/plain') {
      const read = await downloadGrosFile(files, row.data)
      return read.text
        ? { html: originalPreviewHtml(read.text), image: null }
        : null
    }
  } catch {
    /* Keep the user's own draft available when its source is gone. */
  }
  return null
}
