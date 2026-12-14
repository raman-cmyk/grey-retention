import 'server-only'
import { createServiceClient } from '@/lib/supabase/service'
import { readInBatches } from './in-batches'
import { sectionEmail } from './sections'
import { originalPreviewHtml } from './original-preview-html'
import { createOriginalPreviewCache } from './original-preview-cache'
import {
  formatFromCounts,
  type ReferenceFormat
} from '@/features/competitors/library/reference-library/model'

export type OriginalPreview = { html: string; format: ReferenceFormat }

const previewCache = createOriginalPreviewCache()

/**
 * Call ONLY with rows already authorized by workspace/follow/niche/pick AND
 * observerAllowed. Reads just those originals from private storage; never
 * returns raw MIME, storage paths, receiving addresses or signed bucket URLs.
 * Pictures stay at their original addresses and load directly in the browser.
 */
export async function originalPreviews(
  rows: readonly { inbox_message_id?: string | null; synthetic?: boolean }[]
) {
  const ids = [
    ...new Set(
      rows.flatMap((e) =>
        !e.synthetic && e.inbox_message_id ? [e.inbox_message_id] : []
      )
    )
  ]
  const previews = new Map<string, OriginalPreview>()
  if (!ids.length) return previews
  const db = createServiceClient()
  if (!db) return previews
  const read = await readInBatches(ids, (chunk) =>
    db.from('inbox_messages').select('id,html_path').in('id', chunk)
  )
  if (read.error) return previews
  // Bound storage concurrency, including when several brands are followed.
  let next = 0
  await Promise.all(
    Array.from({ length: Math.min(6, read.data.length) }, async () => {
      while (next < read.data.length) {
        const row = read.data[next++]!
        if (!row.html_path) continue
        try {
          const path = row.html_path
          const preview = await previewCache.read(
            `${process.env.NEXT_PUBLIC_SUPABASE_URL ?? ''}:${row.id}:${path}`,
            async () => {
              const got = await db.storage.from('inbox-raw').download(path)
              if (got.error || !got.data || got.data.size > 2_000_000)
                return null
              const html = await got.data.text()
              const sections = sectionEmail(html).sections
              const words = sections.reduce((n, s) => n + s.words, 0)
              const images = sections.reduce((n, s) => n + s.images, 0)
              return {
                html: originalPreviewHtml(html),
                format: formatFromCounts(words, images)
              }
            }
          )
          if (preview) previews.set(row.id, preview)
        } catch {
          /* One unavailable original does not hide other emails. */
        }
      }
    })
  )
  return previews
}
