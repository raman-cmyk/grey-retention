import { z } from 'zod'
import { photoKey } from '@/features/brand/onboarding/site/photos'

/**
 * PHOTO-TAG-001 (owner request, 15 Dec 2026): what GROS knows about each
 * brand photo after looking at it once. Pure: the reads and the model call
 * are in `./store`, `./run` and `./agent`.
 */

export const photoKinds = [
  'packshot',
  'lifestyle',
  'model',
  'detail',
  'texture',
  'group',
  'infographic',
  'banner',
  'ugc',
  'logo',
  'other'
] as const
export type PhotoKind = (typeof photoKinds)[number]

export const textAmounts = ['none', 'small', 'large'] as const
export type TextAmount = (typeof textAmounts)[number]

/** The owner's words for each kind. */
export const kindWords: Record<PhotoKind, string> = {
  packshot: 'Clean product shot',
  lifestyle: 'Lifestyle',
  model: 'Person with product',
  detail: 'Close-up',
  texture: 'Texture',
  group: 'Group or flat lay',
  infographic: 'Photo with words or badges',
  banner: 'Designed banner',
  ugc: 'Customer photo',
  logo: 'Logo',
  other: 'Other'
}

/** One saved row, as the job and the Brand page read it. */
export type PhotoTagRow = {
  id: string
  url: string
  url_key: string
  product_id: string | null
  source: 'catalog' | 'gallery' | 'site'
  position: number
  state: 'queued' | 'tagging' | 'tagged' | 'failed'
  kind: PhotoKind | null
  text_amount: TextAmount | null
  people: boolean | null
  plain_background: boolean | null
  crop_safe: boolean | null
  width: number | null
  height: number | null
  about: string | null
}

/** One photo's answer from the tagger. */
export const taggedPhoto = z.object({
  index: z.number().int().min(0).max(7),
  kind: z.enum(photoKinds),
  text: z.enum(textAmounts),
  people: z.boolean(),
  plain_background: z.boolean(),
  crop_safe: z.boolean(),
  about: z.string().trim().min(1).max(200)
})
export const taggerAnswer = z.object({
  photos: z.array(taggedPhoto).max(8)
})
export type TaggerAnswer = z.infer<typeof taggerAnswer>

/**
 * A photo may be cropped (a circle, a square, a wide band, cover-fit) only
 * when the tagger said so and it has no words on it. Untagged photos are
 * never cropped: GROS has not looked at them yet.
 */
export function cropSafe(
  row: Pick<PhotoTagRow, 'state' | 'crop_safe' | 'text_amount'>
) {
  return (
    row.state === 'tagged' &&
    row.crop_safe === true &&
    row.text_amount === 'none'
  )
}

const usableKinds = new Set<PhotoKind>([
  'packshot',
  'lifestyle',
  'model',
  'detail',
  'texture',
  'group',
  'infographic',
  'ugc',
  'other'
])

/** A photo as the reference designer sees it. */
export type DesignPhoto = {
  /** Short handle, e.g. P3 or C1; the designer uses `url` in the HTML. */
  id: string
  url: string
  kind: PhotoKind | 'cutout' | 'not_checked'
  /** Words printed on the picture itself (not the product's own label). */
  text: TextAmount | 'unknown'
  people: boolean | null
  background: 'plain' | 'busy' | 'transparent' | 'unknown'
  /**
   * `any`: may be cropped or put in a circle. `whole`: show it whole at its
   * own shape (contain, never cover, never a circle).
   */
  crop: 'any' | 'whole'
  /** Width / height, two decimals; null when unknown. */
  aspect: number | null
  product: { id: string; title: string } | null
  about: string | null
}

export type DesignCutout = {
  productId: string
  /** What the designer writes; swapped for the real link when compiled. */
  url: string
  width: number
  height: number
}

const aspectOf = (w: number | null, h: number | null) =>
  w && h ? Math.round((w / h) * 100) / 100 : null

/** How many photos the designer sees at most (keeps the prompt bounded). */
export const maxDesignPhotos = 60

/**
 * The photos the reference designer may use, best first: for each product
 * its clean shots, then its other photos; then lifestyle and customer
 * photos; cut-outs last. Logos and designed banners are left out. Catalog
 * photos not looked at yet are listed as `not_checked` and never cropped.
 */
export function designPhotos(
  rows: readonly PhotoTagRow[],
  products: readonly { id: string; title: string; image: string }[],
  cutouts: readonly DesignCutout[] = []
): DesignPhoto[] {
  const title = new Map(products.map((p) => [p.id, p.title]))
  const rank = (r: PhotoTagRow) =>
    r.kind === 'packshot' && r.text_amount === 'none'
      ? 0
      : r.kind === 'lifestyle' || r.kind === 'model'
        ? 1
        : r.kind === 'group' || r.kind === 'ugc'
          ? 2
          : r.kind === 'infographic'
            ? 4
            : 3
  const tagged = rows
    .filter((r) => r.state === 'tagged' && r.kind && usableKinds.has(r.kind))
    .sort(
      (a, b) =>
        rank(a) - rank(b) ||
        Number(!a.product_id) - Number(!b.product_id) ||
        a.position - b.position
    )
  const seen = new Set<string>()
  // The same photo at another size or version is one photo.
  const key = (url: string) => {
    try {
      return photoKey(url)
    } catch {
      return url
    }
  }
  const out: DesignPhoto[] = []
  const add = (photo: Omit<DesignPhoto, 'id'>, prefix: 'P' | 'C') => {
    if (seen.has(key(photo.url)) || out.length >= maxDesignPhotos) return
    seen.add(key(photo.url))
    out.push({
      id: `${prefix}${out.filter((p) => p.id.startsWith(prefix)).length + 1}`,
      ...photo
    })
  }
  for (const r of tagged)
    add(
      {
        url: r.url,
        kind: r.kind!,
        text: r.text_amount ?? 'unknown',
        people: r.people,
        background: r.plain_background ? 'plain' : 'busy',
        crop: cropSafe(r) ? 'any' : 'whole',
        aspect: aspectOf(r.width, r.height),
        product: r.product_id
          ? { id: r.product_id, title: title.get(r.product_id) ?? '' }
          : null,
        about: r.about
      },
      'P'
    )
  // The catalog's own photo of a product not looked at yet.
  for (const p of products)
    if (!seen.has(key(p.image)))
      add(
        {
          url: p.image,
          kind: 'not_checked',
          text: 'unknown',
          people: null,
          background: 'unknown',
          crop: 'whole',
          aspect: null,
          product: { id: p.id, title: p.title },
          about: null
        },
        'P'
      )
  for (const c of cutouts)
    add(
      {
        url: c.url,
        kind: 'cutout',
        text: 'none',
        people: false,
        background: 'transparent',
        crop: 'any',
        aspect: aspectOf(c.width, c.height),
        product: { id: c.productId, title: title.get(c.productId) ?? '' },
        about: 'The product alone on a see-through background'
      },
      'C'
    )
  return out
}

/** The kinds of photo the library holds, and what is missing. */
export type PhotoCheck = {
  tagged: number
  waiting: number
  failed: number
  /** Photos with words or badges on them, kept out of cropped spots. */
  withText: number
  counts: { kind: PhotoKind; count: number }[]
  missing: { need: string; have: number; want: number; why: string }[]
}

/**
 * What the photo library is missing for emails. Each need says how many
 * GROS found and how many it wants, and why, in the owner's words.
 */
export function photoCheck(rows: readonly PhotoTagRow[]): PhotoCheck {
  const tagged = rows.filter((r) => r.state === 'tagged')
  const count = (test: (r: PhotoTagRow) => boolean) =>
    tagged.filter(test).length
  const counts = photoKinds
    .map((kind) => ({ kind, count: count((r) => r.kind === kind) }))
    .filter((c) => c.count > 0)
  const wide = (r: PhotoTagRow) =>
    !!r.width && !!r.height && r.width / r.height >= 1.4
  const needs = [
    {
      need: 'Lifestyle photos with people',
      have: count(
        (r) =>
          (r.kind === 'lifestyle' || r.kind === 'model' || r.kind === 'ugc') &&
          r.people === true &&
          r.text_amount !== 'large'
      ),
      want: 3,
      why: 'Many hero sections are built around people using the product. Without them GROS rebuilds those sections around a product photo.'
    },
    {
      need: 'Clean product shots with no words on them',
      have: count((r) => r.kind === 'packshot' && r.text_amount === 'none'),
      want: 3,
      why: 'Product cards, circles and grids need photos that can be cropped without cutting off words.'
    },
    {
      need: 'Wide photos for banners',
      have: count(
        (r) => wide(r) && r.text_amount === 'none' && r.kind !== 'banner'
      ),
      want: 2,
      why: 'Wide hero bands look best with a wide photo; a square photo has to be cropped hard.'
    },
    {
      need: 'Close-ups or textures',
      have: count(
        (r) =>
          (r.kind === 'detail' || r.kind === 'texture') &&
          r.text_amount === 'none'
      ),
      want: 2,
      why: 'Ingredient and quality sections use close-ups of the product.'
    },
    {
      need: 'Group shots or flat lays',
      have: count((r) => r.kind === 'group' && r.text_amount !== 'large'),
      want: 1,
      why: 'Bundles, sets and gift emails show several products together.'
    }
  ]
  return {
    tagged: tagged.length,
    waiting: rows.filter((r) => r.state === 'queued' || r.state === 'tagging')
      .length,
    failed: rows.filter((r) => r.state === 'failed').length,
    withText: count((r) => r.text_amount !== 'none'),
    counts,
    missing: tagged.length ? needs.filter((n) => n.have < n.want) : []
  }
}
