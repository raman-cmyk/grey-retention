import type { CartField, CartTags } from './cart-block'
import { cartKey } from './cart-block'

/**
 * FLOW-103: which fields of the store's own Added to Cart event carry the
 * product a reader left. Stores name them differently (Klaviyo's own
 * snippet says `AddedItemProductName`, others `ProductName` or `Name`), so
 * GROS looks at the store's latest real events and uses a field only when
 * every one of them carries a usable value under one of the names it
 * knows. A part with no such field is saved in its plain version.
 */
const names: Record<CartField, readonly string[]> = {
  name: [
    'AddedItemProductName',
    'ProductName',
    'Product Name',
    'Name',
    'ProductTitle',
    'Title',
    'product_name',
    'item_name',
    'title',
    'name'
  ],
  image: [
    'AddedItemImageURL',
    'ImageURL',
    'Image URL',
    'ProductImageURL',
    'ImageUrl',
    'ImageSrc',
    'Image',
    'image_url',
    'image'
  ],
  link: [
    'AddedItemURL',
    'ProductURL',
    'Product URL',
    'URL',
    'Url',
    'product_url',
    'url'
  ],
  price: ['AddedItemPrice', 'ItemPrice', 'Price', 'price']
}

const https = (value: unknown) => {
  if (typeof value !== 'string' || /\s/.test(value) || value.length > 2000)
    return false
  try {
    return new URL(value).protocol === 'https:'
  } catch {
    return false
  }
}
const usable: Record<CartField, (value: unknown) => boolean> = {
  name: (v) => typeof v === 'string' && !!v.trim() && v.length <= 300,
  image: https,
  link: https,
  price: (v) =>
    (typeof v === 'number' && Number.isFinite(v) && v > 0) ||
    (typeof v === 'string' &&
      /^\d{1,9}(?:\.\d{1,4})?$/.test(v) &&
      Number(v) > 0)
}

/** The newest events looked at. */
export const cartSample = 10

export function cartEventFields(
  events: { props: Record<string, unknown> }[]
): CartTags {
  const sample = events.slice(0, cartSample)
  const fields: CartTags = {}
  if (!sample.length) return fields
  for (const part of Object.keys(names) as CartField[]) {
    const key = names[part].find(
      (name) =>
        cartKey.test(name) &&
        sample.every(
          (event) =>
            Object.hasOwn(event.props, name) && usable[part](event.props[name])
        )
    )
    if (key) fields[part] = key
  }
  return fields
}
