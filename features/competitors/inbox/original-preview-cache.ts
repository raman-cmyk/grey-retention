import 'server-only'
import type { OriginalPreview } from './original-previews'

/**
 * Original HTML is immutable. Reuse only its sanitized preview, never a
 * membership, Sheet rating, removal decision, metadata row or signed URL.
 * Callers must reauthorize and resolve the current storage path first.
 * Bounded per warm server; a cold server simply reads Storage again.
 */
export function createOriginalPreviewCache({
  maxBytes = 16 * 1024 * 1024,
  maxEntries = 200,
  ttlMs = 5 * 60 * 1000,
  now = Date.now
} = {}) {
  const entries = new Map<
    string,
    { preview: OriginalPreview; bytes: number; expires: number }
  >()
  const inFlight = new Map<string, Promise<OriginalPreview | null>>()
  let bytes = 0
  const remove = (key: string) => {
    const entry = entries.get(key)
    if (entry) bytes -= entry.bytes
    entries.delete(key)
  }
  return {
    async read(
      key: string,
      load: () => Promise<OriginalPreview | null>
    ): Promise<OriginalPreview | null> {
      const hit = entries.get(key)
      if (hit && hit.expires > now()) {
        entries.delete(key)
        entries.set(key, hit)
        return hit.preview
      }
      if (hit) remove(key)
      const running = inFlight.get(key)
      if (running) return running
      const pending = (async () => {
        const preview = await load()
        if (!preview) return null
        // UTF-16 strings: budget their retained memory, including the key.
        const size = 2 * (preview.html.length + key.length)
        if (size > maxBytes || maxEntries < 1) return preview
        for (const [k, entry] of entries) if (entry.expires <= now()) remove(k)
        while (entries.size >= maxEntries || bytes + size > maxBytes) {
          const oldest = entries.keys().next().value
          if (oldest === undefined) break
          remove(oldest)
        }
        entries.set(key, { preview, bytes: size, expires: now() + ttlMs })
        bytes += size
        return preview
      })()
      inFlight.set(key, pending)
      try {
        return await pending
      } finally {
        inFlight.delete(key)
      }
    }
  }
}
