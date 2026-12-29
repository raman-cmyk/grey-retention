import { photoKey } from './photos'

/**
 * UI-BRAND-11: the photos the owner hid on Brand, Photos
 * (`brand_hidden_photos`), by photo key. No email or popup uses one.
 */
type Reader = {
  from(table: string): {
    select(columns: string): {
      eq(
        column: string,
        value: string
      ): {
        limit(
          n: number
        ): PromiseLike<{ data: unknown; error: { code?: string } | null }>
      }
    }
  }
}

/** A photo's key, or null for an address that is not one. */
export function hiddenKey(url: string): string | null {
  try {
    return photoKey(url)
  } catch {
    return null
  }
}

/** The keys of the photos the owner hid. A failed read throws. */
export async function readHiddenPhotos(
  db: unknown,
  tenantId: string
): Promise<Set<string>> {
  const { data, error } = await (db as Reader)
    .from('brand_hidden_photos')
    .select('photo_key')
    .eq('tenant_id', tenantId)
    .limit(500)
  if (error) throw error
  const rows = Array.isArray(data) ? data : []
  return new Set(
    rows.flatMap((row) => {
      const key = (row as { photo_key?: unknown })?.photo_key
      return typeof key === 'string' ? [key] : []
    })
  )
}

/** True when the owner hid this photo. */
export function isHidden(hidden: ReadonlySet<string>, url: string): boolean {
  if (!hidden.size) return false
  const key = hiddenKey(url)
  return key !== null && hidden.has(key)
}
