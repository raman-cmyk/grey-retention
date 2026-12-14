import 'server-only'
import { z } from 'zod'
import { createImageFetcher } from '@/features/competitors/inbox/image-fetch'
import { emailPhotoUrl } from '@/features/brand/onboarding/site/photos'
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
