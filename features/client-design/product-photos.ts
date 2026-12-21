import 'server-only'
import { createHash } from 'node:crypto'
import { z } from 'zod'
import { readEmailCutouts } from '@/features/cutouts/store'
import { photoKey } from '@/features/brand/onboarding/site/photos'
import {
  catalogPhotoLabel,
  photoUse,
  type CatalogPhotoLabel
} from '@/features/photo-tags/labels'
import { shopifyImageUrl } from '@/features/photo-tags/gallery'
import { untyped } from '@/features/popups/data'
import type { Store } from '@/features/email/build/ports'
import type { ClientDesignDb } from './store'

export type ProductPhoto = {
  url: string
  shopify_image_id: string | null
  shopify_product_id: string | null
  shopify_variant_ids: string[]
  id: string
  kind: string
  has_claims: boolean | null
  promotional_words: string[]
  blank: boolean
  visual_label?: CatalogPhotoLabel
}

const gallerySchema = z.object({
  variants: z.array(z.object({ id: z.string(), title: z.string() })),
  photos: z.array(
    z.object({
      url: z.string(),
      shopify_image_id: z.string(),
      shopify_product_id: z.string(),
      shopify_variant_ids: z.array(z.string())
    })
  )
})

type PhotoCheck = {
  url: string
  product_id: string | null
  source: string | null
  position: number | null
  status: string
  error_code: string | null
  checked_by: string | null
  kind: string | null
  photo_type: string | null
  has_text: boolean | null
  has_badges_or_arrows: boolean | null
  has_watermark: boolean | null
  is_uniform: boolean | null
  promotional_words: string[] | null
  catalog_label: unknown
}

export const photoId = (productId: string, url: string) =>
  createHash('sha256').update(productId).update('\n').update(url).digest('hex')

export const reachablePhotoUrl = shopifyImageUrl

export async function readClientProductPhotos(
  db: ClientDesignDb,
  tenantId: string,
  products: Store['products']
) {
  if (!products.length) return []
  const ids = products.map((product) => product.id)
  const photoChecks = () =>
    untyped(db)
      .from('brand_photo_checks')
      .select(
        'url,product_id,source,position,status,error_code,checked_by,kind,photo_type,has_text,has_badges_or_arrows,has_watermark,is_uniform,promotional_words,catalog_label'
      )
      .eq('tenant_id', tenantId)
  const [galleries, checks, cutouts] = await Promise.all([
    untyped(db)
      .from('product_galleries')
      .select('product_id,shopify_manifest')
      .eq('tenant_id', tenantId)
      .in('product_id', ids),
    photoChecks()
      .in('product_id', ids)
      .order('position')
      .order('url')
      .limit(1000),
    readEmailCutouts(db, tenantId).catch(() => [])
  ])
  if (galleries.error || checks.error)
    throw new Error('Product photos could not be checked.')
  const byProduct = new Map(
    (
      (galleries.data ?? []) as {
        product_id: string
        shopify_manifest: unknown
      }[]
    ).map((g) => [
      g.product_id,
      gallerySchema.safeParse(g.shopify_manifest).data
    ])
  )
  const checkRows = (checks.data ?? []) as PhotoCheck[]
  const byUrl = new Map(checkRows.map((c) => [c.url, c]))
  const missing = [
    ...new Set(
      products
        .flatMap((product) => [
          product.image,
          ...(byProduct.get(product.id)?.photos ?? []).map(({ url }) => url)
        ])
        .filter((url) => reachablePhotoUrl(url) && !byUrl.has(url))
    )
  ]
  // A photo shared by two products can already have a check linked to the
  // other product. Exact trusted catalog URLs can reuse that tenant's check.
  for (let offset = 0; offset < missing.length; offset += 20) {
    const existing = await photoChecks().in(
      'url',
      missing.slice(offset, offset + 20)
    )
    if (existing.error) throw new Error('Product photos could not be checked.')
    for (const check of (existing.data ?? []) as PhotoCheck[])
      byUrl.set(check.url, check)
  }
  return products.map((product) => {
    const gallery = byProduct.get(product.id)
    const legacyGallery = checkRows
      .filter(
        (check) => check.product_id === product.id && check.source === 'gallery'
      )
      .sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
    const synced = gallery?.photos?.length
      ? gallery.photos
      : [product.image, ...legacyGallery.map(({ url }) => url)].map((url) => ({
          url,
          shopify_image_id: null,
          shopify_product_id: null,
          shopify_variant_ids: [] as string[]
        }))
    const sources = synced.filter(({ url }) => {
      const check = byUrl.get(url)
      return (
        reachablePhotoUrl(url) &&
        (check?.status !== 'failed' ||
          check.error_code === 'unsupported_image' ||
          !!catalogPhotoLabel(check.catalog_label))
      )
    })
    const unique = new Map(sources.map((p) => [p.url, p]))
    const photos: ProductPhoto[] = [...unique.values()].map((source) => {
      const check = byUrl.get(source.url)
      const reviewed = check?.status === 'done' && check.checked_by === 'model'
      const label = catalogPhotoLabel(check?.catalog_label)
      const words = label?.promotionalWords ?? check?.promotional_words ?? []
      const has_claims = label
        ? Boolean(
            words.length ||
            label.hasBadgesOrArrows ||
            label.hasWatermark ||
            label.kind === 'infographic' ||
            label.kind === 'banner'
          )
        : reviewed
          ? Boolean(
              words.length ||
              check?.has_badges_or_arrows ||
              check?.has_watermark ||
              check?.kind === 'infographic' ||
              (check?.promotional_words == null && check?.has_text)
            )
          : null
      const kind =
        label?.kind ??
        (check?.photo_type === 'cutout'
          ? 'cutout'
          : check?.kind === 'packshot' || check?.photo_type === 'product'
            ? 'packshot'
            : check?.kind === 'infographic' ||
                check?.photo_type === 'infographic'
              ? 'infographic'
              : check?.kind === 'lifestyle' ||
                  check?.kind === 'model' ||
                  check?.photo_type === 'lifestyle'
                ? 'lifestyle'
                : 'other')
      return {
        ...source,
        id: photoId(product.id, source.url),
        kind,
        has_claims,
        promotional_words: words,
        blank: label?.blank ?? check?.is_uniform === true,
        ...(label ? { visual_label: label } : {})
      }
    })
    const cleanSource = cutouts.find(
      (cutout) => cutout.productId === product.id
    )
    const parent =
      cleanSource &&
      photos.find(
        (photo) =>
          !photo.blank &&
          canPlaceProductPhoto(photo) &&
          photoKey(photo.url) === cleanSource.sourceKey
      )
    const cutout =
      cleanSource && parent && reachablePhotoUrl(cleanSource.image)
        ? {
            ...parent,
            url: cleanSource.image,
            kind: 'cutout',
            has_claims: false,
            promotional_words: [] as string[],
            blank: false
          }
        : null
    return {
      product_id: product.id,
      variants: gallery?.variants ?? [],
      photos: photos.filter(
        (photo) =>
          !photo.blank &&
          (!photo.visual_label ||
            photoUse(photo.visual_label) !== 'not_product_artwork')
      ),
      cutout,
      all_photos_have_claims:
        photos.length > 0 &&
        photos.length === unique.size &&
        photos.every((photo) => photo.has_claims === true)
    }
  })
}

export function canPlaceProductPhoto(photo: ProductPhoto) {
  return (
    photo.has_claims === false &&
    (!photo.visual_label ||
      photoUse(photo.visual_label) === 'email_or_reference')
  )
}

export type ProductInventory = Awaited<
  ReturnType<typeof readClientProductPhotos>
>

type ProductAssetProvenance = {
  productId: string
  sourcePhotoId: string
  fetchUrl?: string
  sourceUrl?: string
  recoverySource?: ProductPhoto
}

export function assetProductSource(
  inventory: ProductInventory,
  input: {
    image_url: string
    product_id?: string
    source_photo_id?: string
    role: 'catalog' | 'lifestyle' | 'generated'
  }
): ProductAssetProvenance | undefined {
  if (input.role === 'generated' && !input.product_id && !input.source_photo_id)
    return undefined
  const product = inventory.find(
    ({ product_id }) => product_id === input.product_id
  )
  if (!product) throw new Error('Choose a product ID from this job.')
  if (input.role === 'generated') {
    const source = product.photos.find(({ id }) => id === input.source_photo_id)
    if (!source)
      throw new Error('Choose a synced source photo for that exact product.')
    return {
      productId: product.product_id,
      sourcePhotoId: source.id,
      ...(source.has_claims === null ? { recoverySource: source } : {})
    }
  }
  const cutout = product.cutout
  if (
    cutout &&
    input.source_photo_id === cutout.id &&
    input.image_url.split('?')[0] === cutout.url.split('?')[0]
  )
    return {
      productId: product.product_id,
      sourcePhotoId: cutout.id,
      fetchUrl: cutout.url,
      sourceUrl: cutout.url.split('?')[0]!
    }
  const option = product.photos.find(
    (photo) =>
      photo.url === input.image_url &&
      (!input.source_photo_id || photo.id === input.source_photo_id)
  )
  if (!option || !canPlaceProductPhoto(option))
    throw new Error(
      'Choose a synced, checked photo without claims or the real cutout for that product.'
    )
  return { productId: product.product_id, sourcePhotoId: option.id }
}

export function hasVerifiedProductPhoto(
  inventory: ProductInventory,
  asset: {
    product_id: string | null
    source_photo_id: string | null
    role: string
  }
) {
  const source = inventory
    .find((product) => product.product_id === asset.product_id)
    ?.photos.find((photo) => photo.id === asset.source_photo_id)
  return Boolean(
    source &&
    (asset.role === 'generated' ||
      ((asset.role === 'catalog' || asset.role === 'lifestyle') &&
        canPlaceProductPhoto(source)))
  )
}
