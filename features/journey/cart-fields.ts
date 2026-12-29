import { isEventKey, type CartField, type CartTags } from './cart-block'
import { recipes, type FlowKind } from './recipes'

/**
 * FLOW-103: which fields of the store's own event carry the product a reader
 * left. Stores name them differently (Klaviyo's own snippet says
 * `AddedItemProductName`, others `ProductName` or `Name`), so GROS looks at
 * the store's latest real events and uses a field only when every one of
 * them carries a usable value under one of the names it knows. A part with
 * no such field is saved in its plain version.
 */
const product: Record<CartField, readonly string[]> = {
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

/**
 * FLOW-108: a checkout holds a list of products and one link back to all of
 * them. The name and picture come from the first product of ONE list, so they
 * never belong to two different products. Its price is not used: it is a bare
 * number in the shopper's own currency (`reader.noPrice` in recipes.ts).
 */
const checkoutLinks = [
  'extra.checkout_url',
  'extra.responsive_checkout_url',
  'extra.CheckoutURL',
  'CheckoutURL',
  'checkout_url'
]
const checkoutItems: ({ list: string } & Record<
  'name' | 'image',
  readonly string[]
>)[] = [
  {
    // Shopify, as Klaviyo syncs it.
    list: 'extra.line_items.0',
    name: ['title', 'product.title', 'name'],
    image: ['product.images.0.src', 'product.image.src']
  },
  ...['Items.0', 'extra.Items.0', 'items.0', 'extra.items.0'].map((list) => ({
    // Klaviyo's guide for stores that send their own events, and others.
    list,
    name: ['ProductName', 'Name', 'product_name', 'title', 'name'],
    image: ['ImageURL', 'Images.0.URL', 'image_url', 'image']
  }))
]

/**
 * FLOW-110: an order is such a list too, and each product may have its own
 * page (Klaviyo's guide says `ProductURL`; Shopify sends none, and then the
 * links lead to the store).
 */
const orderLinks = ['ProductURL', 'URL', 'product_url', 'url']

const https = (value: unknown) => {
  if (typeof value !== 'string' || /\s/.test(value) || value.length > 2000)
    return false
  try {
    return new URL(value).protocol === 'https:'
  } catch {
    return false
  }
}
const usable: Record<keyof CartTags, (value: unknown) => boolean> = {
  name: (v) => typeof v === 'string' && !!v.trim() && v.length <= 300,
  image: https,
  link: https,
  price: (v) =>
    (typeof v === 'number' && Number.isFinite(v) && v > 0) ||
    (typeof v === 'string' &&
      /^\d{1,9}(?:\.\d{1,4})?$/.test(v) &&
      Number(v) > 0),
  // Shopify's Viewed Product sends its shop's own money format: "$48.00".
  priceText: (v) =>
    typeof v === 'string' &&
    /^[^\d{}<>%&]{0,6}\d[\d.,' \u00a0\u202f]{0,14}[^\d{}<>%&]{0,6}$/u.test(v) &&
    /[1-9]/.test(v) &&
    /[^\d.,' \u00a0\u202f]/u.test(v)
}

/** The newest events looked at. */
export const cartSample = 10

type Event = { props: Record<string, unknown> }
const own = (from: unknown, key: string) =>
  from !== null && typeof from === 'object' && Object.hasOwn(from, key)
    ? (from as Record<string, unknown>)[key]
    : undefined
/**
 * The value a tag with this key would show. Klaviyo's API calls the part of
 * an event its tags name `extra` either `extra` or `$extra`.
 */
function valueAt({ props }: Event, key: string) {
  const [first, ...rest] = key.split('.')
  const start =
    own(props, first!) ??
    (rest.length && first === 'extra' ? own(props, '$extra') : undefined)
  return rest.reduce<unknown>(own, start)
}

export function cartEventFields(
  events: Event[],
  kind: FlowKind = 'cart'
): CartTags {
  const sample = events.slice(0, cartSample)
  const fields: CartTags = {}
  if (!sample.length) return fields
  const sent = (part: keyof CartTags, keys: readonly string[]) =>
    keys.find(
      (key) =>
        isEventKey(key) &&
        sample.every((event) => usable[part](valueAt(event, key)))
    )
  const put = (part: keyof CartTags, keys: readonly string[]) => {
    const key = sent(part, keys)
    if (key) fields[part] = key
    else if (part === 'price') put('priceText', keys)
  }
  // FLOW-114: a shipped and a delivered order carry the same list.
  const ordered = recipes[kind].reader.product === 'ordered'
  if (kind !== 'checkout' && !ordered) {
    for (const part of Object.keys(product) as CartField[])
      put(part, product[part])
    return fields
  }
  if (kind === 'checkout') put('link', checkoutLinks)
  const inside = (list: string, keys: readonly string[]) =>
    keys.map((key) => `${list}.${key}`)
  const items = checkoutItems.find(({ list, name }) =>
    sent('name', inside(list, name))
  )
  if (items) {
    put('name', inside(items.list, items.name))
    put('image', inside(items.list, items.image))
    if (ordered) put('link', inside(items.list, orderLinks))
  }
  return fields
}
