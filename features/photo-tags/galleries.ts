import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import { logger } from '@/lib/logger'
import { listCatalog } from '@/features/onboarding/catalog/read'
import { emailPhotoUrl, photoKey } from '@/features/onboarding/site/photos'
import { untyped } from '@/features/popups/data'
import { readGallery } from './gallery'

type Db = SupabaseClient<Database>

/**
 * PHOTO-TAG-002: every photo of a product, not only the catalog's first.
 * Before the photo checks run, each product's own gallery (Shopify
 * `<product page>.json`) is read once and its photos are queued in the one
 * photo check (`queue_gallery_photo_checks`), linked to the product. A
 * product whose gallery was read (even an empty one) is not read again.
 */
export const galleryLimits = {
  /** Workspaces looked at per run, most recently synced first. */
  workspaces: 20,
  /** Galleries read per run, over all workspaces. */
  galleries: 24
}

const key = (url: string) => {
  try {
    return photoKey(url)
  } catch {
    return url
  }
}

/** The gallery photos worth queueing: new photos only, in gallery order. Pure. */
export function newGalleryPhotos(
  gallery: readonly string[],
  known: ReadonlySet<string>,
  catalogImage: string | null
) {
  const seen = new Set(known)
  if (catalogImage) seen.add(key(catalogImage))
  const out: { url: string; position: number }[] = []
  gallery.forEach((url, position) => {
    if (!emailPhotoUrl(url) || seen.has(key(url))) return
    seen.add(key(url))
    out.push({ url, position })
  })
  return out
}

/** Reads and queues galleries until `until`. Never throws; returns how many were read. */
export async function queueGalleries(
  db: Db,
  until: number,
  read: typeof readGallery = readGallery
): Promise<number> {
  let left = galleryLimits.galleries
  let done = 0
  try {
    const live = await db
      .from('catalog_status')
      .select('tenant_id')
      .eq('live', true)
      .order('updated_at', { ascending: false })
      .limit(galleryLimits.workspaces)
    if (live.error) throw live.error
    for (const { tenant_id: tenant } of live.data ?? []) {
      if (left <= 0 || Date.now() >= until) break
      try {
        const [catalog, galleries, checks] = await Promise.all([
          listCatalog(db, tenant, { synthetic: false }),
          untyped(db)
            .from('product_galleries')
            .select('product_id')
            .eq('tenant_id', tenant)
            .limit(2000),
          untyped(db)
            .from('brand_photo_checks')
            .select('url')
            .eq('tenant_id', tenant)
            .limit(3000)
        ])
        if (galleries.error || checks.error)
          throw galleries.error ?? checks.error
        const readAlready = new Set(
          ((galleries.data ?? []) as { product_id: string }[]).map(
            (r) => r.product_id
          )
        )
        const known = new Set(
          ((checks.data ?? []) as { url: string }[]).map((r) => key(r.url))
        )
        for (const product of catalog) {
          if (left <= 0 || Date.now() >= until) break
          if (product.hiddenReason || readAlready.has(product.id)) continue
          left--
          const photos = newGalleryPhotos(
            await read(product.url).catch(() => []),
            known,
            product.image
          )
          for (const p of photos) known.add(key(p.url))
          const queued = await untyped(db).rpc('queue_gallery_photo_checks', {
            t: tenant,
            product: product.id,
            photos
          })
          if (queued.error) throw queued.error
          done++
        }
      } catch (error) {
        logger.warn('photos.gallery_not_queued', {
          code: (error as { code?: string }).code ?? 'gallery_error'
        })
      }
    }
  } catch (error) {
    logger.warn('photos.galleries_unavailable', {
      code: (error as { code?: string }).code ?? 'galleries_error'
    })
  }
  return done
}
