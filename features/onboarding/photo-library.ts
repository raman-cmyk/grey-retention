import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import { listCatalog, type CatalogEntry } from './catalog/read'
import type { SitePageKind } from './findings'
import { hostOf } from './suggested-competitors'
import { emailPhotoUrl, photoKey, type PhotoKind } from './site/photos'

/**
 * The photo library (owner pick #59, ONB-059b): every product and
 * lifestyle photo of the brand, tagged for reuse. The catalog's own
 * product pictures first (each with its product), then the photos the
 * Site reader kept from the brand's pages (`brand_photos`, a live read
 * only). Only photos an email can show (`emailPhotoUrl`); the same photo
 * from both is listed once, as the catalog's, with the page's description
 * when the catalog has none. While the catalog was read from the fake
 * Klaviyo, only its sample products count, never mixed with a real
 * store's; a workspace whose catalog was never read has only its site's.
 * Site photos count only while they come from the workspace's current
 * website (the owner may have changed it since).
 */

export type LibraryPhoto = {
  url: string
  kind: PhotoKind
  /** Where it came from: the store's catalog or its own pages. */
  source: 'catalog' | 'site'
  /** Its description (untrusted text): the page's, or the product's title. */
  alt: string | null
  /** The page it was found on (site photos). */
  page: SitePageKind | null
  /** The product it shows (catalog photos). */
  productId: string | null
  /**
   * POP-IMG-102: the product's price (major units), best-seller place and
   * page address (catalog photos), so a popup can leave out add-ons such as
   * shipping protection or gift cards.
   */
  price?: number | null
  bestsellerRank?: number | null
  productUrl?: string | null
  /**
   * POP-IMG-102: its price as a share of the store's median price, and its
   * units sold (90 days) as a share of all other products' units (see
   * `storeShares`); null when the store has too little to tell.
   */
  priceVsMedian?: number | null
  unitsVsOthers?: number | null
}

type Shares = { priceVsMedian: number | null; unitsVsOthers: number | null }

/**
 * POP-IMG-102: each product's price against the store's median price and
 * its units sold against everything else's (by product id), so a tiny item
 * that rides along with most orders (shipping protection) is told from a
 * cheap real best seller. The median needs at least five priced products.
 * Pure.
 */
export function storeShares(
  catalog: readonly {
    id: string
    amount?: number | null
    unitsSold90d?: number | null
  }[]
): Map<string, Shares> {
  const prices = catalog
    .map((p) => p.amount ?? 0)
    .filter((a) => Number.isFinite(a) && a > 0)
    .sort((a, b) => a - b)
  const mid = prices.length >> 1
  const median =
    prices.length < 5
      ? null
      : prices.length % 2
        ? prices[mid]!
        : (prices[mid - 1]! + prices[mid]!) / 2
  const units = (p: { unitsSold90d?: number | null }) =>
    Math.max(0, p.unitsSold90d ?? 0)
  const total = catalog.reduce((s, p) => s + units(p), 0)
  const out = new Map<string, Shares>()
  for (const p of catalog) {
    const others = total - units(p)
    out.set(p.id, {
      priceVsMedian:
        median && p.amount != null && p.amount > 0 ? p.amount / median : null,
      unitsVsOthers: others > 0 ? units(p) / others : null
    })
  }
  return out
}

type Db = SupabaseClient<Database>

/** The library, best first. Pure, for tests. */
export function photoLibrary(
  catalog: readonly (Pick<
    CatalogEntry,
    'id' | 'title' | 'image' | 'hiddenReason'
  > &
    Partial<
      Pick<CatalogEntry, 'amount' | 'bestsellerRank' | 'url' | 'unitsSold90d'>
    >)[],
  site: readonly {
    url: string
    kind: string
    page: string
    alt: string | null
  }[]
): LibraryPhoto[] {
  const out = new Map<string, LibraryPhoto>()
  // Over the whole catalog, hidden products included (a store's prices).
  const shares = catalog.some(
    (p) => p.amount !== undefined || p.unitsSold90d !== undefined
  )
    ? storeShares(catalog)
    : null
  for (const p of catalog) {
    // A product no email shows (unpublished, a duplicate, priced in
    // another currency) gives no photo either.
    if (p.hiddenReason || !p.image || !emailPhotoUrl(p.image)) continue
    const key = photoKey(p.image)
    if (out.has(key)) continue
    out.set(key, {
      url: p.image,
      kind: 'product',
      source: 'catalog',
      alt: p.title.trim() || null,
      page: null,
      productId: p.id,
      ...(p.amount !== undefined ? { price: p.amount } : {}),
      ...(p.bestsellerRank !== undefined
        ? { bestsellerRank: p.bestsellerRank }
        : {}),
      ...(p.url !== undefined ? { productUrl: p.url } : {}),
      ...(shares?.get(p.id) ?? {})
    })
  }
  for (const p of site) {
    if (!emailPhotoUrl(p.url)) continue
    const key = photoKey(p.url)
    const was = out.get(key)
    if (was) {
      // The catalog's own copy, with the page's words when it has none.
      if (!was.alt && p.alt) out.set(key, { ...was, alt: p.alt })
      continue
    }
    out.set(key, {
      url: p.url,
      kind: p.kind === 'product' ? 'product' : 'lifestyle',
      source: 'site',
      alt: p.alt,
      page: p.page as SitePageKind,
      productId: null
    })
  }
  return [...out.values()]
}

/**
 * The workspace's photo library. Called with the member's own client
 * (row rules), or with the worker's after the caller checked the person
 * may see this workspace. A failed read throws.
 */
export async function readPhotoLibrary(
  db: Db,
  tenantId: string
): Promise<LibraryPhoto[]> {
  const [status, profile, set] = await Promise.all([
    db
      .from('catalog_status')
      .select('live')
      .eq('tenant_id', tenantId)
      .maybeSingle(),
    db
      .from('brand_profiles')
      .select('domain')
      .eq('tenant_id', tenantId)
      .maybeSingle(),
    db
      .from('brand_photo_sets')
      .select('domain,run_id')
      .eq('tenant_id', tenantId)
      .maybeSingle()
  ])
  for (const r of [status, profile, set]) if (r.error) throw r.error
  // The set's own photos only: never a newer set's under an older website.
  const site = set.data
    ? await db
        .from('brand_photos')
        .select('url,kind,page,alt')
        .eq('tenant_id', tenantId)
        .eq('run_id', set.data.run_id)
        .order('position', { ascending: true })
        .limit(200)
    : { data: [], error: null }
  if (site.error) throw site.error
  const catalog = status.data
    ? await listCatalog(db, tenantId, { synthetic: !status.data.live })
    : []
  const current = hostOf(profile.data?.domain ?? '')
  const sameSite = !!current && set.data?.domain === current
  return photoLibrary(catalog, sameSite ? (site.data ?? []) : [])
}
