import 'server-only'
import type { LibraryItem } from '@/features/competitors/library/reference-library/model'
import { originalPreviews, type OriginalPreview } from './original-previews'

type PreviewRow = {
  id: string
  inbox_message_id?: string | null
  synthetic?: boolean
  format_override?: string | null
}

export type OriginalPreviewReader = (
  rows: readonly PreviewRow[]
) => Promise<Map<string, OriginalPreview>>

/**
 * Request-local plan. Readers register only rows that passed all their
 * authorization and fresh Observer checks. No original is downloaded until
 * the selected collection has been filtered and paginated. Private inbox
 * locators and manual overrides never become properties of browser items.
 */
export function deferredPreviews(
  read: OriginalPreviewReader = originalPreviews
) {
  const sources = new Map<string, PreviewRow>()
  return {
    collect: async (rows: readonly PreviewRow[]) => {
      for (const row of rows)
        sources.set(row.id, {
          id: row.id,
          inbox_message_id: row.inbox_message_id,
          synthetic: row.synthetic,
          format_override: row.format_override
        })
      return new Map<string, OriginalPreview>()
    },
    async hydrate(items: readonly LibraryItem[]): Promise<LibraryItem[]> {
      const rows = items.flatMap((item) => {
        const row = item.source === 'competitor' ? sources.get(item.id) : null
        return row ? [row] : []
      })
      if (!rows.length) return [...items]
      const originals = await read(rows)
      return items.map((item) => {
        const row = item.source === 'competitor' ? sources.get(item.id) : null
        const original = originals.get(row?.inbox_message_id ?? '')
        if (!row || !original) return item
        const corrected = row.format_override
        return {
          ...item,
          original,
          format:
            corrected === 'design' || corrected === 'text'
              ? corrected
              : original.format
        }
      })
    }
  }
}
