import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import type { CatalogProduct } from '@/features/assembly/inputs'
import { readProductChoices } from '../choices'
import { maxProducts, minorUnits } from './clean'
import { isNonProduct } from './non-product'

/**
 * The cleaned Klaviyo catalog as the other agents read it (ONB-102): the
 * Brand pulse (bestsellers, new arrivals, stock), the Content locker and
 * the assembly (real products, prices, photos and links only). RLS lets
 * any active member read it.
 */
export type CatalogEntry = {
  /** The product's id in this app (campaigns point at it). */
  id: string
  /** Klaviyo's id of it. */
  externalId: string
  title: string
  url: string
  /** In the store currency, e.g. "$89.00". */
  price: string
  /** In major units, e.g. 89. */
  amount: number
  currency: string
  /** Shown only when it is a temporary sale, e.g. "$120.00". */
  compareAt: string | null
  image: string | null
  featurable: boolean
  /** Why it is not featurable (no photo, a duplicate, `owner`…), or null. */
  hiddenReason: string | null
  unitsSold30d: number
  unitsSold90d: number
  /** 1 for the best seller; null when it did not sell in 90 days. */
  bestsellerRank: number | null
  /** When it was added to the store, if known (ISO time). */
  launchedAt: string | null
  newArrival: boolean
  /**
   * Units in stock; null when the store does not say, or when the product
   * is sold out and the owner wants it in his emails anyway.
   */
  stock: number | null
}

const money = (minor: number, currency: string) => {
  const amount = minor / minorUnits(currency)
  return {
    amount,
    text: new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency
    }).format(amount)
  }
}

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const productColumns =
  'id,external_id,title,url,price_minor,currency,compare_at_minor,compare_at_is_sale,image_url,featurable,hidden_reason,units_30d,units_90d,bestseller_rank,launched_at,new_arrival,stock,stock_known'

/** Rows read beyond the products wanted, for the add-ons left out (ONB-202). */
const addOnRoom = 100

/**
 * The workspace's current Klaviyo products (retired ones left out), best
 * sellers first. With `featurableOnly`, only those emails may feature.
 * Add-ons (package protection, gift cards, tips) are never among them, also
 * when the last catalog read still stored one as featurable (ONB-202). Nor
 * are the products the owner never wants promoted (ONB-NEW-001), except in
 * an email that already exists (`keep`). His choices that cannot be read
 * fail the read: a product he ruled out is never featured by accident.
 */
export async function listCatalog(
  db: SupabaseClient<Database>,
  tenantId: string,
  options: {
    featurableOnly?: boolean
    /** Only the fake Klaviyo's products (true) or only real ones (false). */
    synthetic?: boolean
    /** Add-ons an email that already exists features: these stay (ONB-202). */
    keep?: readonly string[] | 'all'
  } = {}
): Promise<CatalogEntry[]> {
  const { keep } = options
  const kept = keep === 'all' || !!keep?.length
  let query = db
    .from('products')
    .select(productColumns)
    .eq('tenant_id', tenantId)
    .eq('source', 'klaviyo')
    .is('retired_at', null)
    .order('bestseller_rank', { ascending: true, nullsFirst: false })
    .order('title')
    .limit(maxProducts + addOnRoom)
  if (options.featurableOnly) query = query.eq('featurable', true)
  if (options.synthetic !== undefined)
    query = query.eq('synthetic', options.synthetic)
  const addOnRows = () => {
    let addOns = db
      .from('products')
      .select(productColumns)
      .eq('tenant_id', tenantId)
      .eq('source', 'klaviyo')
      .is('retired_at', null)
      .or('featurable.eq.true,hidden_reason.eq.not_picked')
      .order('title')
      .limit(1000)
    if (keep && keep !== 'all')
      addOns = addOns.in(
        'id',
        keep.filter((id) => uuid.test(id))
      )
    if (options.synthetic !== undefined)
      addOns = addOns.eq('synthetic', options.synthetic)
    return addOns
  }
  const [{ data, error }, extra, choices] = await Promise.all([
    query,
    kept ? addOnRows() : { data: [], error: null },
    readProductChoices(db, tenantId)
  ])
  if (error) throw error
  if (extra.error) throw extra.error
  const products = [
    ...(data ?? []).filter((p) => !isNonProduct(p)).slice(0, maxProducts),
    ...(extra.data ?? [])
      .filter((p) => isNonProduct(p))
      .map((p) => ({ ...p, featurable: true, hidden_reason: null }))
  ]
  const ruledOut = (id: string) =>
    choices.get(id) === 'never' && keep !== 'all' && !keep?.includes(id)
  return products.flatMap((p) => {
    const never = ruledOut(p.id)
    if (never && options.featurableOnly) return []
    const price = money(p.price_minor, p.currency)
    return {
      id: p.id,
      externalId: p.external_id ?? '',
      title: p.title,
      url: p.url,
      price: price.text,
      amount: price.amount,
      currency: p.currency,
      compareAt:
        p.compare_at_is_sale && p.compare_at_minor !== null
          ? money(p.compare_at_minor, p.currency).text
          : null,
      image: p.image_url,
      featurable: p.featurable && !never,
      hiddenReason: never ? 'owner' : p.hidden_reason,
      unitsSold30d: p.units_30d ?? 0,
      unitsSold90d: p.units_90d ?? 0,
      bestsellerRank: p.bestseller_rank,
      launchedAt: p.launched_at,
      newArrival: p.new_arrival,
      stock:
        !p.stock_known || (p.stock === 0 && choices.get(p.id) === 'sold_out_ok')
          ? null
          : p.stock
    }
  })
}

/**
 * The catalog as the assembly takes it (`CatalogProduct`): only products
 * with a photo, and a compare-at price only when it is a temporary sale.
 */
export function assemblyProducts(entries: CatalogEntry[]): CatalogProduct[] {
  return entries.flatMap((e) =>
    e.image
      ? [
          {
            id: e.id,
            title: e.title,
            price: e.price,
            ...(e.compareAt
              ? { compareAt: e.compareAt, compareAtIsSale: true }
              : {}),
            image: e.image,
            url: e.url,
            featurable: e.featurable
          }
        ]
      : []
  )
}
