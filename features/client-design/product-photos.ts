import 'server-only'
import { createHash } from 'node:crypto'
import { z } from 'zod'
import { readEmailCutouts } from '@/features/cutouts/store'
import { photoKey } from '@/features/onboarding/site/photos'
import { shopifyImageUrl } from '@/features/photo-tags/gallery'
import { untyped } from '@/features/popups/data'
import type { Store } from '@/features/email-build/ports'
import type { ClientDesignDb } from './store'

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
  status: string
  checked_by: string | null
  kind: string | null
  photo_type: string | null
  has_text: boolean | null
  has_badges_or_arrows: boolean | null
  has_watermark: boolean | null
  is_uniform: boolean | null
  promotional_words: string[] | null
}

export const photoId = (productId: string, url: string) =>
  createHash('sha256').update(productId).update('\n').update(url).digest('hex')

export const reachablePhotoUrl = shopifyImageUrl

export async function readClientProductPhotos(
  db: ClientDesignDb,
  tenantId: string,
  products: Store['products']
) {
  const [galleries, checks, cutouts] = await Promise.all([
    untyped(db)
      .from('product_galleries')
      .select('product_id,shopify_manifest')
      .eq('tenant_id', tenantId)
      .in(
        'product_id',
        products.map((p) => p.id)
      ),
    untyped(db)
      .from('brand_photo_checks')
      .select(
        'url,status,checked_by,kind,photo_type,has_text,has_badges_or_arrows,has_watermark,is_uniform,promotional_words'
      )
      .eq('tenant_id', tenantId)
      .limit(3000),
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
  const byUrl = new Map(
    ((checks.data ?? []) as PhotoCheck[]).map((c) => [c.url, c])
  )
  return products.map((product) => {
    const gallery = byProduct.get(product.id)
    const synced = gallery?.photos ?? []
    const sources = (
      synced.length
        ? synced
        : [
            {
              url: product.image,
              shopify_image_id: null,
              shopify_product_id: null,
              shopify_variant_ids: [] as string[]
            }
          ]
    ).filter(
      ({ url }) => reachablePhotoUrl(url) && byUrl.get(url)?.status !== 'failed'
    )
    const unique = new Map(sources.map((p) => [p.url, p]))
    const photos = [...unique.values()].map((source) => {
      const check = byUrl.get(source.url)
      const reviewed = check?.status === 'done' && check.checked_by === 'model'
      const words = check?.promotional_words ?? []
      const has_claims = reviewed
        ? Boolean(
            words.length ||
            check?.has_badges_or_arrows ||
            check?.has_watermark ||
            check?.kind === 'infographic' ||
            (check?.promotional_words == null && check?.has_text)
          )
        : null
      const kind =
        check?.photo_type === 'cutout'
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
                : 'other'
      return {
        ...source,
        id: photoId(product.id, source.url),
        kind,
        has_claims,
        promotional_words: words,
        blank: check?.is_uniform === true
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
          photo.has_claims === false &&
          photoKey(photo.url) === cleanSource.sourceKey
      )
    const cutout =
      cleanSource && parent && reachablePhotoUrl(cleanSource.image)
        ? {
            url: cleanSource.image,
            id: parent.id,
            kind: 'cutout',
            has_claims: false,
            promotional_words: [] as string[],
            blank: false
          }
        : null
    return {
      product_id: product.id,
      variants: gallery?.variants ?? [],
      photos: photos.filter((photo) => !photo.blank),
      cutout,
      all_photos_have_claims:
        photos.length > 0 &&
        photos.length === unique.size &&
        photos.every((photo) => photo.has_claims === true)
    }
  })
}

type Inventory = Awaited<ReturnType<typeof readClientProductPhotos>>

export function assetProductSource(
  inventory: Inventory,
  input: {
    image_url: string
    product_id?: string
    source_photo_id?: string
    role: 'catalog' | 'lifestyle' | 'generated'
  }
) {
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
    return { productId: product.product_id, sourcePhotoId: source.id }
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
  if (!option || option.has_claims !== false)
    throw new Error(
      'Choose a synced, checked photo without claims or the real cutout for that product.'
    )
  return { productId: product.product_id, sourcePhotoId: option.id }
}

export function hasVerifiedProductPhoto(
  inventory: Inventory,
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
        source.has_claims === false))
  )
}
