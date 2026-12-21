import type { Store } from '@/features/email/build/ports'
import type { CloneTenantConfig } from '@/features/figma-design/clone-v2'
import { photoKey } from '@/features/brand/onboarding/site/photos'
import type { V9Product } from './preflight'

export const v9ProductProofVersion = 1

const ownedLink = (value: string, site: string) => {
  const url = new URL(value)
  const host = (u: URL) => u.hostname.replace(/^www\./, '')
  return (
    url.protocol === 'https:' &&
    !url.username &&
    !url.password &&
    host(url) === host(new URL(site)) &&
    url.pathname !== '/'
  )
}

export function catalogProductsForV9(
  store: Pick<Store, 'sample' | 'brand' | 'products'>,
  selected: readonly string[],
  labels: NonNullable<CloneTenantConfig['referenceV9']>['productLabels'] = {},
  campaignId?: string
): V9Product[] {
  if (
    store.sample ||
    !selected.length ||
    new Set(selected).size !== selected.length
  )
    throw new Error('Choose distinct featured products from your live catalog.')
  const destinations = new Set<string>()
  const packaging = new Set<string>()
  return selected.map((id) => {
    const product = store.products.find((p) => p.id === id && p.featurable)
    if (!product)
      throw new Error(
        'A featured product is no longer available in your live catalog.'
      )
    const { title, url, price, image } = product
    let imageKey: string
    let destination: string
    try {
      if (
        !ownedLink(url, store.brand.site) ||
        new URL(image).protocol !== 'https:'
      )
        throw new Error()
      imageKey = photoKey(image)
      const path = new URL(url)
      path.hash = ''
      path.searchParams.delete('utm_source')
      path.searchParams.delete('utm_medium')
      path.searchParams.delete('utm_campaign')
      path.searchParams.sort()
      destination = path.pathname.replace(/\/$/, '') + path.search
    } catch {
      throw new Error(
        `${title} needs a valid store product page and catalog photo.`
      )
    }
    // A campaign-specific confirmation cannot satisfy another campaign.
    const label = (campaignId && labels[`${campaignId}:${id}`]) || labels[id]
    if (!label || Array.isArray(label) || label.title !== title)
      throw new Error(
        `Confirm the exact packaging text and current catalog photo for ${title} before running v9.`
      )
    if (
      destinations.has(destination) ||
      packaging.has(imageKey) ||
      packaging.has(label.photoSha256)
    )
      throw new Error(
        `${title} shares a product destination or packaging photo with another featured product. Each needs its own verified identity.`
      )
    destinations.add(destination)
    packaging.add(imageKey)
    packaging.add(label.photoSha256)
    return {
      id,
      name: title,
      url,
      price,
      photos: [image],
      label_text: label.lines,
      photo_sha256: label.photoSha256
    }
  })
}

export function assertV9CatalogUnchanged(
  saved: readonly V9Product[],
  current: readonly V9Product[]
) {
  if (saved.length !== current.length)
    throw new Error('The featured product selection has changed.')
  for (const [index, product] of saved.entries()) {
    const fresh = current[index]
    if (
      !fresh ||
      product.id !== fresh.id ||
      product.name !== fresh.name ||
      product.url !== fresh.url ||
      product.price !== fresh.price ||
      product.photo_sha256 !== fresh.photo_sha256 ||
      product.photos[0] !== fresh.photos[0] ||
      JSON.stringify(product.label_text) !== JSON.stringify(fresh.label_text)
    )
      throw new Error(
        `${product.name} changed in the catalog or packaging approval. Refresh the product evidence and start a new draft.`
      )
  }
}
