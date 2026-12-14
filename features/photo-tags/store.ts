import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import type { PhotoKind, PhotoTagRow, TextAmount } from './tags'

/**
 * PHOTO-TAG-001: the `brand_photo_tags` table and its commands, until the
 * generated types are refreshed (`pnpm supabase:types` after the migration
 * is applied).
 */
type TagDatabase = Database & {
  public: {
    Tables: {
      brand_photo_tags: {
        Row: PhotoTagRow & { tenant_id: string }
        Insert: never
        Update: never
        Relationships: []
      }
    }
    Functions: {
      queue_brand_photo_tags: {
        Args: { t: string; photos: QueuedPhoto[] }
        Returns: number
      }
      claim_brand_photo_tags: {
        Args: { n: number; t?: string | null; pass_over?: string[] }
        Returns: ClaimedPhoto[]
      }
      record_brand_photo_tags: {
        Args: { c: string; results: PhotoResult[] }
        Returns: number
      }
      release_brand_photo_tags: { Args: { c: string }; Returns: number }
    }
  }
}

type Db = SupabaseClient<Database>
export const photoTags = (db: Db) =>
  db as unknown as SupabaseClient<TagDatabase>

export type QueuedPhoto = {
  url: string
  key: string
  product?: string | null
  source: 'catalog' | 'gallery' | 'site'
  position?: number
}

export type ClaimedPhoto = {
  id: string
  tenant_id: string
  url: string
  product_id: string | null
  source: 'catalog' | 'gallery' | 'site'
  claim: string
}

export const photoFailures = [
  'fetch_failed',
  'not_a_photo',
  'too_large',
  'model_failed'
] as const
export type PhotoFailure = (typeof photoFailures)[number]

export type PhotoResult =
  | {
      id: string
      kind: PhotoKind
      text: TextAmount
      people: boolean
      plain: boolean
      crop_safe: boolean
      width: number | null
      height: number | null
      about: string
      model: string
    }
  | { id: string; failure: PhotoFailure }

const columns =
  'id,url,url_key,product_id,source,position,state,kind,text_amount,people,plain_background,crop_safe,width,height,about'

/**
 * A workspace's photo tags. Called with the member's own client (row
 * rules) or the job's. A failed read throws.
 */
export async function readPhotoTags(
  db: Db,
  tenantId: string
): Promise<PhotoTagRow[]> {
  const { data, error } = await photoTags(db)
    .from('brand_photo_tags')
    .select(columns)
    .eq('tenant_id', tenantId)
    .order('position', { ascending: true })
    .order('created_at', { ascending: true })
    .limit(1500)
  if (error) throw error
  return (data ?? []) as PhotoTagRow[]
}

/** Queues photos, 200 a call. Returns how many were new. */
export async function queuePhotoTags(
  db: Db,
  tenantId: string,
  photos: readonly QueuedPhoto[]
): Promise<number> {
  let added = 0
  for (let i = 0; i < photos.length; i += 200) {
    const { data, error } = await photoTags(db).rpc('queue_brand_photo_tags', {
      t: tenantId,
      photos: photos.slice(i, i + 200) as QueuedPhoto[]
    })
    if (error) throw error
    added += data ?? 0
  }
  return added
}

export async function claimPhotoTags(
  db: Db,
  n: number,
  tenantId: string | null = null,
  skip: readonly string[] = []
): Promise<ClaimedPhoto[]> {
  const { data, error } = await photoTags(db).rpc('claim_brand_photo_tags', {
    n,
    t: tenantId,
    pass_over: [...skip]
  })
  if (error) throw error
  return (data ?? []) as ClaimedPhoto[]
}

export async function recordPhotoTags(
  db: Db,
  claim: string,
  results: readonly PhotoResult[]
): Promise<number> {
  const { data, error } = await photoTags(db).rpc('record_brand_photo_tags', {
    c: claim,
    results: results as PhotoResult[]
  })
  if (error) throw error
  return data ?? 0
}

export async function releasePhotoTags(db: Db, claim: string) {
  const { error } = await photoTags(db).rpc('release_brand_photo_tags', {
    c: claim
  })
  if (error) throw error
}
