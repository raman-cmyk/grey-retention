import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'

/**
 * IMG-CUT-001: product cut-outs (`product_cutouts`, private bucket
 * `product-cutouts`). The table and its commands until the generated types
 * are refreshed (`pnpm supabase:types` after the migration is applied).
 */
export type CutoutRow = {
  id: string
  tenant_id: string
  source_url: string
  source_key: string
  product_id: string | null
  state: 'queued' | 'done' | 'failed'
  failure: string | null
  path: string | null
  width: number | null
  height: number | null
  bytes: number | null
  etag: string | null
  created_at: string
  finished_at: string | null
}

export type CutoutDatabase = Database & {
  public: {
    Tables: {
      product_cutouts: {
        Row: CutoutRow
        Insert: never
        Update: never
        Relationships: []
      }
    }
    Functions: {
      queue_product_cutout: {
        Args: {
          t: string
          source_url: string
          source_key: string
          product?: string | null
        }
        Returns: string | null
      }
      record_product_cutout: {
        Args: {
          job: string
          lease: string
          width: number
          height: number
          bytes: number
        }
        Returns: undefined
      }
      fail_product_cutout: {
        Args: { job: string; lease: string; failure: string }
        Returns: undefined
      }
    }
  }
}

export const cutoutBucket = 'product-cutouts'
export const cutouts = (db: SupabaseClient<Database>) =>
  db as unknown as SupabaseClient<CutoutDatabase>

/** A workspace's cut-outs as the Brand page shows them. */
export type CutoutsView = {
  /** Finished cut-outs, newest first, each with a short signed link. */
  images: {
    id: string
    url: string
    /** The catalog product it shows, when known. */
    productId: string | null
    /** The photo it was cut from. */
    source: string
  }[]
  /** Photos still waiting for the worker. */
  waiting: number
  /** Photos with no product to cut out, or that could not be read. */
  failed: number
}

/**
 * How long a cut-out's link in an email works: a year, as the design
 * studio's pictures (`pictureLinkSeconds`); Klaviyo keeps its own copy
 * when the draft is made.
 */
export const emailCutoutLinkSeconds = 365 * 24 * 60 * 60

/** A product's cut-out as an email takes it. */
export type EmailCutout = {
  productId: string
  /** The key of the photo it was cut from (`photoKey`). */
  sourceKey: string
  image: string
  width: number
  height: number
}

/**
 * IMG-CUT-002: the newest finished cut-out of each catalog product, each
 * with a link an email can show. A failed read throws; the caller goes on
 * without cut-outs.
 */
export async function readEmailCutouts(
  db: SupabaseClient<Database>,
  tenantId: string
): Promise<EmailCutout[]> {
  const { data, error } = await cutouts(db)
    .from('product_cutouts')
    .select('product_id,source_key,path,width,height')
    .eq('tenant_id', tenantId)
    .eq('state', 'done')
    .not('product_id', 'is', null)
    .order('finished_at', { ascending: false })
    .order('id', { ascending: true })
    .limit(maxShown)
  if (error) throw error
  const newest = new Map<
    string,
    { sourceKey: string; path: string; width: number; height: number }
  >()
  for (const r of data ?? []) {
    if (!r.product_id || !r.path || !r.width || !r.height) continue
    if (!newest.has(r.product_id))
      newest.set(r.product_id, {
        sourceKey: r.source_key,
        path: r.path,
        width: r.width,
        height: r.height
      })
  }
  if (!newest.size) return []
  const signed = await db.storage.from(cutoutBucket).createSignedUrls(
    [...newest.values()].map((c) => c.path),
    emailCutoutLinkSeconds
  )
  if (signed.error) throw signed.error
  const urlByPath = new Map(
    (signed.data ?? []).flatMap((s) =>
      s.path && s.signedUrl && !s.error ? [[s.path, s.signedUrl] as const] : []
    )
  )
  return [...newest].flatMap(([productId, c]) => {
    const image = urlByPath.get(c.path)
    return image
      ? [
          {
            productId,
            sourceKey: c.sourceKey,
            image,
            width: c.width,
            height: c.height
          }
        ]
      : []
  })
}

/** How long a cut-out's link on the page works. */
export const cutoutLinkSeconds = 3600
const maxShown = 600

/**
 * The workspace's cut-outs, read with the member's own client (row rules
 * and the bucket's own policy decide). A failed read throws.
 */
export async function readCutouts(
  db: SupabaseClient<Database>,
  tenantId: string
): Promise<CutoutsView> {
  const { data, error } = await cutouts(db)
    .from('product_cutouts')
    .select('id,source_url,product_id,state,path')
    .eq('tenant_id', tenantId)
    .order('created_at', { ascending: false })
    .order('id', { ascending: true })
    .limit(maxShown)
  if (error) throw error
  const rows = data ?? []
  const done = rows.filter((r) => r.state === 'done' && r.path)
  const signed = done.length
    ? await db.storage.from(cutoutBucket).createSignedUrls(
        done.map((r) => r.path!),
        cutoutLinkSeconds
      )
    : { data: [], error: null }
  if (signed.error) throw signed.error
  const urlByPath = new Map(
    (signed.data ?? []).flatMap((s) =>
      s.path && s.signedUrl && !s.error ? [[s.path, s.signedUrl] as const] : []
    )
  )
  return {
    images: done.flatMap((r) => {
      const url = urlByPath.get(r.path!)
      return url
        ? [{ id: r.id, url, productId: r.product_id, source: r.source_url }]
        : []
    }),
    waiting: rows.filter((r) => r.state === 'queued').length,
    failed: rows.filter((r) => r.state === 'failed').length
  }
}
