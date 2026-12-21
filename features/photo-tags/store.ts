import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import { untyped } from '@/features/popups/data'
import { samplesAllowed } from '@/features/popups/photo-check'
import { photoKey } from '@/features/brand/onboarding/site/photos'
import { catalogPhotoLabel } from './labels'
import {
  photoKinds,
  type PhotoKind,
  type PhotoTagRow,
  type TextAmount
} from './tags'

/**
 * PHOTO-TAG-002: the brand's photo checks (`brand_photo_checks`, the one
 * photo check popups and emails share) in the shape the email designer and
 * the Brand page read. Pure mapping below; the read is `readPhotoTags`.
 */

export type CheckRow = {
  url: string
  status: string
  attempts: number | string | null
  checked_by: string | null
  has_text: boolean | null
  text_coverage: number | string | null
  photo_type: string | null
  has_badges_or_arrows: boolean | null
  has_watermark: boolean | null
  kind: string | null
  people: boolean | null
  plain_background: boolean | null
  crop_safe: boolean | null
  width: number | null
  height: number | null
  about: string | null
  product_id: string | null
  source: string | null
  position: number | null
  catalog_label?: unknown
}

/** The popup check's type as the designer's kind, for older checks. */
const typeKind: Record<string, PhotoKind> = {
  lifestyle: 'lifestyle',
  product: 'packshot',
  infographic: 'infographic',
  cutout: 'packshot',
  logo: 'logo',
  collage: 'group'
}

const key = (url: string) => {
  try {
    return photoKey(url)
  } catch {
    return url
  }
}

/**
 * One check as a tag. A check with no design details yet (made before
 * they existed) keeps its words answer and is never croppable until its
 * second look; a sample answer counts only where samples are allowed.
 */
export function checkToTag(
  row: CheckRow,
  catalog: ReadonlyMap<string, string>,
  samples: boolean = samplesAllowed()
): PhotoTagRow {
  const attempts = Number(row.attempts ?? 0)
  const label = catalogPhotoLabel(row.catalog_label)
  const usable =
    !!label ||
    (row.status === 'done' && (row.checked_by === 'model' || samples))
  const state: PhotoTagRow['state'] = usable
    ? 'tagged'
    : row.status === 'failed' && attempts >= 4
      ? 'failed'
      : row.status === 'checking'
        ? 'tagging'
        : 'queued'
  const words = label
    ? !!(
        label.packagingText.length ||
        label.promotionalWords.length ||
        label.hasBadgesOrArrows ||
        label.hasWatermark
      )
    : !!row.has_text || !!row.has_badges_or_arrows || !!row.has_watermark
  const text: TextAmount = !words
    ? 'none'
    : Number(row.text_coverage ?? 0) >= 0.1
      ? 'large'
      : 'small'
  const kind =
    row.kind && (photoKinds as readonly string[]).includes(row.kind)
      ? (row.kind as PhotoKind)
      : row.photo_type
        ? (typeKind[row.photo_type] ?? 'other')
        : null
  const tagged = state === 'tagged'
  return {
    id: row.url,
    url: row.url,
    url_key: key(row.url),
    product_id: row.product_id ?? catalog.get(row.url) ?? null,
    source:
      row.source === 'gallery' ||
      row.source === 'site' ||
      row.source === 'catalog'
        ? row.source
        : catalog.has(row.url)
          ? 'catalog'
          : 'site',
    position: row.position ?? 0,
    state,
    kind: tagged ? (label?.kind ?? kind) : null,
    text_amount: tagged ? text : null,
    people: tagged ? row.people : null,
    plain_background: tagged ? row.plain_background : null,
    // Unknown until the photo had its design look: never cropped meanwhile.
    crop_safe: tagged ? row.crop_safe : null,
    width: row.width,
    height: row.height,
    about: label?.description ?? row.about,
    ...(label ? { catalog_label: label } : {})
  }
}

const columns =
  'url,status,attempts,checked_by,has_text,text_coverage,photo_type,has_badges_or_arrows,has_watermark,kind,people,plain_background,crop_safe,width,height,about,product_id,source,position,catalog_label'

/**
 * A workspace's photo tags. Called with the member's own client (row
 * rules) or the job's. A failed read throws.
 */
export async function readPhotoTags(
  db: SupabaseClient<Database>,
  tenantId: string
): Promise<PhotoTagRow[]> {
  const [checks, products] = await Promise.all([
    untyped(db)
      .from('brand_photo_checks')
      .select(columns)
      .eq('tenant_id', tenantId)
      .order('priority', { ascending: true })
      .limit(3000),
    db
      .from('products')
      .select('id,image_url')
      .eq('tenant_id', tenantId)
      .limit(3000)
  ])
  if (checks.error) throw checks.error
  // The product links are a convenience: a failed read leaves them out.
  const catalog = new Map(
    (products.error ? [] : (products.data ?? [])).flatMap((p) =>
      p.image_url ? [[p.image_url, p.id] as const] : []
    )
  )
  return ((checks.data ?? []) as unknown as CheckRow[]).map((row) =>
    checkToTag(row, catalog)
  )
}
