import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import { readEmailCutouts } from '@/features/cutouts/store'
import { readPhotoTags } from '@/features/photo-tags/store'
import { designPhotos, type DesignPhoto } from '@/features/photo-tags/tags'
import { cutoutPlaceholder } from './compile'

export type BrandPhotoAssets = {
  photos: DesignPhoto[]
  /** Cut-out placeholder address → its real (signed) link. */
  cutoutLinks: Record<string, string>
  /** The cut-outs' stored paths (signed links change on every read). */
  cutoutPaths: Set<string>
}

/** The address path of a signed storage link, without its token. */
export const storagePath = (url: string) => {
  try {
    const u = new URL(url)
    return `${u.host}${u.pathname}`
  } catch {
    return null
  }
}

/**
 * PHOTO-TAG-001: every brand photo the designer may use, with its tags, and
 * the products' cut-outs. Only photos of products the email may feature
 * (or of no product) count. Cut-outs get a stable placeholder address while
 * the email is designed; the compiler swaps in the real link. Read failures
 * give no photos (the catalog's own photos still count, never cropped).
 */
export async function brandPhotoAssets(
  db: SupabaseClient<Database>,
  tenantId: string,
  products: readonly { id: string; title: string; image: string }[]
): Promise<BrandPhotoAssets> {
  const [tags, cutouts] = await Promise.all([
    readPhotoTags(db, tenantId).catch(() => []),
    readEmailCutouts(db, tenantId).catch(() => [])
  ])
  const allowed = new Set(products.map((p) => p.id))
  const cutoutLinks: Record<string, string> = {}
  const cutoutPaths = new Set<string>()
  const photos = designPhotos(
    tags.filter((t) => !t.product_id || allowed.has(t.product_id)),
    products,
    cutouts
      .filter((c) => allowed.has(c.productId))
      .map((c) => {
        const url = cutoutPlaceholder(c.productId)
        cutoutLinks[url] = c.image
        const path = storagePath(c.image)
        if (path) cutoutPaths.add(path)
        return { productId: c.productId, url, width: c.width, height: c.height }
      })
  )
  return { photos, cutoutLinks, cutoutPaths }
}
