import 'server-only'
import { z } from 'zod'
import { createImageFetcher } from '@/features/competitors/inbox/image-fetch'
import {
  emailPhotoUrl,
  publicHost
} from '@/features/brand/onboarding/site/photos'
import type { ImageFetcher } from '@/lib/providers/image-fetch'

/**
 * PHOTO-TAG-001: every photo of a product, not only the catalog's first.
 * Most small stores run on Shopify, whose product pages answer
 * `<product page>.json` with the product's whole gallery. Read through the
 * same DNS-pinned, size-capped downloader as pictures; any other store (or
 * any failure) gives no gallery, and the catalog's own photo still counts.
 */

const galleryFetcher = createImageFetcher({
  accept: 'application/json',
  types: /^(?:application\/(?:json|javascript)|text\/javascript)/i,
  protocols: ['https:'],
  ports: ['443']
})

const shopifyProduct = z.object({
  product: z.object({
    images: z
      .array(z.object({ src: z.string().max(1000) }).passthrough())
      .max(250)
  })
})

export function shopifyImageUrl(address: string) {
  try {
    const url = new URL(address)
    return (
      address.length <= 1500 &&
      url.protocol === 'https:' &&
      !url.username &&
      !url.password &&
      !url.port &&
      !/[{}]/.test(address) &&
      publicHost(url.hostname) &&
      !/\.(?:invalid|example|test)$/.test(url.hostname)
    )
  } catch {
    return false
  }
}

const shopifyId = z
  .union([z.string().regex(/^\d+$/), z.number().int().positive()])
  .transform(String)
const manifestSchema = z.object({
  product: z.object({
    id: shopifyId,
    images: z
      .array(
        z.object({
          id: shopifyId,
          src: z.string().max(1500),
          product_id: shopifyId.optional(),
          variant_ids: z.array(shopifyId).default([])
        })
      )
      .max(250),
    variants: z
      .array(
        z.object({
          id: shopifyId,
          title: z.string().trim().max(200),
          image_id: shopifyId.nullish()
        })
      )
      .max(250)
      .default([])
  })
})

export function shopifyGallery(body: unknown) {
  const result = manifestSchema.safeParse(body)
  if (!result.success) return null
  const product = result.data.product
  const variantIds = new Set(product.variants.map(({ id }) => id))
  return {
    shopify_product_id: product.id,
    variants: product.variants.map(({ id, title }) => ({ id, title })),
    photos: product.images.flatMap((image, position) => {
      const url = image.src.startsWith('//') ? `https:${image.src}` : image.src
      if (
        !shopifyImageUrl(url) ||
        (image.product_id && image.product_id !== product.id)
      )
        return []
      return [
        {
          url,
          position,
          shopify_image_id: image.id,
          shopify_product_id: product.id,
          shopify_variant_ids: [
            ...new Set([
              ...image.variant_ids.filter((id) => variantIds.has(id)),
              ...product.variants
                .filter((v) => v.image_id === image.id)
                .map((v) => v.id)
            ])
          ]
        }
      ]
    })
  }
}

export async function readShopifyGallery(productUrl: string) {
  const address = galleryAddress(productUrl)
  if (!address) return null
  const got = await galleryFetcher.fetch(address, {
    maxBytes: 1_000_000,
    timeoutMs: 4_000
  })
  if (!got.ok) return null
  try {
    return shopifyGallery(JSON.parse(Buffer.from(got.bytes).toString('utf8')))
  } catch {
    return null
  }
}

/** Photos per product kept at most (the catalog's first included). */
export const maxGallery = 10

/** The `.json` address of a Shopify product page, or null. */
export function galleryAddress(productUrl: string): string | null {
  let u: URL
  try {
    u = new URL(productUrl)
  } catch {
    return null
  }
  if (u.protocol !== 'https:' || u.username || u.password) return null
  const path = u.pathname.replace(/\/+$/, '')
  if (!/\/products\/[^/]+$/.test(path) || /\.(?:json|js)$/i.test(path))
    return null
  return `${u.origin}${path}.json`
}

/** The gallery's email-safe photos in order; empty when there is none. */
export function galleryPhotos(body: unknown): string[] {
  const parsed = shopifyProduct.safeParse(body)
  if (!parsed.success) return []
  const out: string[] = []
  for (const image of parsed.data.product.images) {
    const src = image.src.startsWith('//') ? `https:${image.src}` : image.src
    if (emailPhotoUrl(src) && !out.includes(src)) out.push(src)
    if (out.length >= maxGallery) break
  }
  return out
}

export async function readGallery(
  productUrl: string,
  options: { fetcher?: ImageFetcher; timeoutMs?: number } = {}
): Promise<string[]> {
  const address = galleryAddress(productUrl)
  if (!address) return []
  const got = await (options.fetcher ?? galleryFetcher).fetch(address, {
    maxBytes: 600_000,
    timeoutMs: options.timeoutMs ?? 4_000
  })
  if (!got.ok) return []
  try {
    return galleryPhotos(JSON.parse(Buffer.from(got.bytes).toString('utf8')))
  } catch {
    return []
  }
}
