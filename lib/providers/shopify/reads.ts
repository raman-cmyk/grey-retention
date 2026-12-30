import 'server-only'
import { z } from 'zod'
import {
  codeDocuments,
  codesPerQuestion,
  productPageSize,
  productsDocument,
  searchDocument,
  sellableDocument,
  sellablePageSize,
  shopDocument,
  stockDocument,
  stockPageSize,
  storeCodesDocument
} from './documents'
import { ShopifyError } from './errors'
import { shopDomainPattern, type ShopifyStore } from './key-store'

/** Everything the store says is checked here; an odd item is left out. */
const id = z
  .union([z.string(), z.number()])
  .transform(String)
  .pipe(z.string().regex(/^[0-9]{1,20}$/))
const amount = z
  .union([z.string(), z.number()])
  .transform(Number)
  .pipe(z.number().finite().min(0))
const time = z
  .string()
  .transform((s) => new Date(s))
  .refine((d) => Number.isFinite(d.getTime()))
  .transform((d) => d.toISOString())
const price = z.object({
  minVariantPrice: z.object({
    amount,
    currencyCode: z.string().regex(/^[A-Z]{3}$/)
  })
})
const prices = z.object({
  minVariantPrice: price.shape.minVariantPrice,
  maxVariantPrice: z.object({ amount })
})
const compareAt = z
  .object({
    minVariantCompareAtPrice: z.object({ amount }).nullish(),
    maxVariantCompareAtPrice: z.object({ amount }).nullish()
  })
  .nullish()

/**
 * The price before the sale, beside the lowest price. With several prices
 * the lowest of each may belong to different variants ("$60, now $10" for a
 * $10 one never reduced), so it counts only when the cheapest and the
 * dearest are reduced by about as much.
 */
function compareAtOf(
  now: z.infer<typeof prices>,
  before: z.infer<typeof compareAt>
): number | null {
  const low = before?.minVariantCompareAtPrice?.amount || null
  const high = before?.maxVariantCompareAtPrice?.amount || low
  const [min, max] = [now.minVariantPrice.amount, now.maxVariantPrice.amount]
  if (!low || !high) return null
  if (min === max && low === high) return low
  return Math.abs(min / low - max / high) <= 0.03 ? low : null
}
const page = z.object({
  hasNextPage: z.boolean(),
  endCursor: z.string().nullish()
})

async function answer<T>(
  store: ShopifyStore,
  schema: z.ZodType<T>,
  document: string,
  variables?: Record<string, unknown>
): Promise<T> {
  const parsed = schema.safeParse(await store.ask(document, variables))
  if (!parsed.success) throw new ShopifyError('invalid_response')
  return parsed.data
}

export type Shop = {
  name: string
  domain: string
  currency: string
  /** The website customers see, like `www.cedar-lane.com`. */
  website: string
}

/** Which store this is: its name, address and currency. */
export async function readShop(store: ShopifyStore): Promise<Shop> {
  const { shop } = await answer(
    store,
    z.object({
      shop: z.object({
        name: z.string(),
        myshopifyDomain: z.string().toLowerCase().regex(shopDomainPattern),
        currencyCode: z.string().regex(/^[A-Z]{3}$/),
        primaryDomain: z.object({ host: z.string().max(253) })
      })
    }),
    shopDocument
  )
  return {
    name: shop.name.trim().slice(0, 200) || shop.myshopifyDomain,
    domain: shop.myshopifyDomain,
    currency: shop.currencyCode,
    website: shop.primaryDomain.host.toLowerCase()
  }
}

const productNode = z.object({
  legacyResourceId: id,
  title: z.string(),
  onlineStoreUrl: z.string().nullish(),
  publishedAt: time.nullish(),
  createdAt: time,
  totalInventory: z.number().int(),
  tracksInventory: z.boolean(),
  variantsCount: z.object({ count: z.number().int() }).nullish(),
  featuredMedia: z
    .object({
      preview: z
        .object({ image: z.object({ url: z.string() }).nullish() })
        .nullish()
    })
    .nullish(),
  priceRangeV2: prices,
  compareAtPriceRange: compareAt
})

export type StoreProduct = {
  /** Shopify's product id, as Klaviyo's store events name it. */
  id: string
  title: string
  /** Its page; null when it is not on the online store. */
  url: string | null
  image: string | null
  price: number
  currency: string
  compareAt: number | null
  createdAt: string
  publishedAt: string | null
  /** How many are left; null when the store does not limit its sale. */
  stock: number | null
  variantCount: number
}

/** Shopify's pace ran out: what was read before still counts. */
const paceOut = (error: unknown) =>
  error instanceof ShopifyError && error.kind === 'rate_limited'

/**
 * The active products, a page at a time while `more()` allows. `complete`
 * is false when the time or Shopify's pace ran out, or a product could not
 * be read.
 */
export async function readProducts(
  store: ShopifyStore,
  more: () => boolean = () => true
): Promise<{ products: StoreProduct[]; complete: boolean; skipped: number }> {
  const schema = z.object({
    products: z.object({ nodes: z.array(z.unknown()).max(250), pageInfo: page })
  })
  const products: StoreProduct[] = []
  let skipped = 0
  let after: string | null = null
  for (let pages = 0; pages < 100; pages++) {
    if (!more()) return { products, complete: false, skipped }
    let result: z.infer<typeof schema>
    try {
      result = await answer(store, schema, productsDocument, {
        first: productPageSize,
        ...(after ? { after } : {})
      })
    } catch (error) {
      if (products.length && paceOut(error))
        return { products, complete: false, skipped }
      throw error
    }
    const nodes = result.products.nodes.flatMap((node) => {
      const p = productNode.safeParse(node)
      if (!p.success) skipped++
      return p.success ? [p.data] : []
    })
    // One left unasked stays at zero until the hourly check asks again:
    // better out of an email for an hour than sold when it is gone.
    const { left } = await stockOf(store, nodes, more)
    for (const p of nodes)
      products.push({
        id: p.legacyResourceId,
        title: p.title,
        url: p.onlineStoreUrl ?? null,
        image: p.featuredMedia?.preview?.image?.url ?? null,
        price: p.priceRangeV2.minVariantPrice.amount,
        currency: p.priceRangeV2.minVariantPrice.currencyCode,
        compareAt: compareAtOf(p.priceRangeV2, p.compareAtPriceRange),
        createdAt: p.createdAt,
        publishedAt: p.publishedAt ?? null,
        stock: left.get(p.legacyResourceId) ?? null,
        variantCount: Math.min(500, Math.max(1, p.variantsCount?.count ?? 1))
      })
    const { hasNextPage, endCursor } = result.products.pageInfo
    if (!hasNextPage) return { products, complete: skipped === 0, skipped }
    if (!endCursor || endCursor === after)
      throw new ShopifyError('invalid_response')
    after = endCursor
  }
  return { products, complete: false, skipped }
}

type Counted = {
  legacyResourceId: string
  totalInventory: number
  tracksInventory: boolean
}
/**
 * How many are left of each counted product. One at zero that the store
 * still sells (pre-orders, "continue selling when out of stock") is not
 * sold out: it is left out here, like one the store does not count.
 * `unasked`: at zero, with no time or pace left to ask about it.
 */
async function stockOf(
  store: ShopifyStore,
  products: Counted[],
  more: () => boolean
): Promise<{ left: Map<string, number>; unasked: Set<string> }> {
  const left = new Map<string, number>()
  for (const p of products)
    if (p.tracksInventory)
      left.set(
        p.legacyResourceId,
        Math.min(999_999_999, Math.max(0, p.totalInventory))
      )
  const zero = [...left].filter(([, n]) => n === 0).map(([key]) => key)
  const unasked = new Set(zero)
  const schema = z.object({
    nodes: z.array(
      z
        .object({
          legacyResourceId: id,
          variants: z.object({
            nodes: z.array(z.object({ availableForSale: z.boolean() }))
          })
        })
        .partial()
        .nullable()
    )
  })
  for (let i = 0; i < zero.length && more(); i += sellablePageSize) {
    const asked = zero.slice(i, i + sellablePageSize)
    let nodes: z.infer<typeof schema>['nodes']
    try {
      ;({ nodes } = await answer(store, schema, sellableDocument, {
        ids: asked.map(gid)
      }))
    } catch (error) {
      if (paceOut(error)) break
      throw error
    }
    for (const key of asked) unasked.delete(key)
    for (const node of nodes)
      if (
        node?.legacyResourceId &&
        node.variants?.nodes.some((v) => v.availableForSale)
      )
        left.delete(node.legacyResourceId)
  }
  return { left, unasked }
}
const gid = (key: string) => `gid://shopify/Product/${key}`

export type ProductNow =
  | { id: string; gone: true }
  | {
      id: string
      gone: false
      /** It has a page on the online store. */
      online: boolean
      stock: number | null
      price: number
      currency: string
    }

/**
 * The saved products as the store has them now, by id. `gone`: deleted or
 * no longer active. Ids not asked for lack of time (or whether one at zero
 * can still be bought) or not read are left out.
 */
export async function readProductsNow(
  store: ShopifyStore,
  ids: string[],
  more: () => boolean = () => true
): Promise<ProductNow[]> {
  const schema = z.object({ nodes: z.array(z.unknown()) })
  const node = z.object({
    legacyResourceId: id,
    status: z.string(),
    onlineStoreUrl: z.string().nullish(),
    totalInventory: z.number().int(),
    tracksInventory: z.boolean(),
    priceRangeV2: price
  })
  const out: ProductNow[] = []
  for (let i = 0; i < ids.length && more(); i += stockPageSize) {
    const asked = ids.slice(i, i + stockPageSize)
    let nodes: unknown[]
    try {
      ;({ nodes } = await answer(store, schema, stockDocument, {
        ids: asked.map(gid)
      }))
    } catch (error) {
      if (out.length && paceOut(error)) break
      throw error
    }
    // One answer for each id, in order: anything else cannot be trusted.
    if (nodes.length !== asked.length)
      throw new ShopifyError('invalid_response')
    const found = nodes.flatMap((n, at) => {
      if (n === null) {
        out.push({ id: asked[at]!, gone: true })
        return []
      }
      const p = node.safeParse(n)
      return p.success && p.data.legacyResourceId === asked[at] ? [p.data] : []
    })
    const sold = (p: (typeof found)[number]) => p.status === 'ACTIVE'
    const { left, unasked } = await stockOf(store, found.filter(sold), more)
    for (const p of found) {
      if (unasked.has(p.legacyResourceId)) continue
      out.push(
        sold(p)
          ? {
              id: p.legacyResourceId,
              gone: false,
              online: !!p.onlineStoreUrl,
              stock: left.get(p.legacyResourceId) ?? null,
              price: p.priceRangeV2.minVariantPrice.amount,
              currency: p.priceRangeV2.minVariantPrice.currencyCode
            }
          : { id: p.legacyResourceId, gone: true }
      )
    }
  }
  return out
}

const discount = z
  .object({
    __typename: z.string(),
    title: z.string().nullish(),
    status: z.enum(['ACTIVE', 'SCHEDULED', 'EXPIRED']),
    startsAt: time.nullish(),
    endsAt: time.nullish(),
    summary: z.string().nullish(),
    usageLimit: z.number().int().nullish(),
    asyncUsageCount: z.number().int().nullish(),
    codesCount: z.object({ count: z.number().int() }).nullish(),
    customerGets: z
      .object({ value: z.object({ percentage: z.number().nullish() }) })
      .nullish(),
    codes: z
      .object({ nodes: z.array(z.object({ code: z.string() })) })
      .nullish()
  })
  .transform((d) => {
    // Another app's discount: Shopify says whether it works, not how much
    // it gives. The owner's own percent then stands.
    const byApp = d.__typename === 'DiscountCodeApp'
    const percent =
      d.__typename === 'DiscountCodeBasic' && d.customerGets?.value.percentage
        ? // Shopify gives a part of one: 0.15 is 15% off.
          Math.round(d.customerGets.value.percentage * 10_000) / 100
        : null
    // One discount can hold many codes, each used once: the count is of
    // all of them together, so it says nothing about this one.
    const usedUp =
      typeof d.usageLimit === 'number' &&
      (d.codesCount?.count ?? 1) <= 1 &&
      (d.asyncUsageCount ?? 0) >= d.usageLimit
    return {
      state:
        d.status === 'EXPIRED' || usedUp
          ? ('ended' as const)
          : percent === null && !byApp
            ? ('other' as const)
            : d.status === 'SCHEDULED'
              ? ('scheduled' as const)
              : ('active' as const),
      percent,
      startsAt: d.startsAt ?? null,
      endsAt: d.endsAt ?? null,
      summary: (d.summary || d.title || '').trim().slice(0, 300),
      code: d.codes?.nodes[0]?.code ?? null
    }
  })

export type CodeNow = {
  /** `other`: works, but is not a plain percent off. */
  state: 'active' | 'scheduled' | 'ended' | 'missing' | 'other'
  /** null when another app sets it, so Shopify does not say how much. */
  percent: number | null
  startsAt: string | null
  endsAt: string | null
}

/**
 * What the store does with each of these codes, by the code as asked. A
 * code not asked for lack of time, or answered oddly, is left out.
 */
export async function readCodes(
  store: ShopifyStore,
  codes: string[],
  more: () => boolean = () => true
): Promise<Map<string, CodeNow>> {
  const out = new Map<string, CodeNow>()
  const schema = z.record(z.string(), z.unknown())
  for (let i = 0; i < codes.length && more(); i += codesPerQuestion) {
    const asked = codes.slice(i, i + codesPerQuestion)
    let said: Record<string, unknown>
    try {
      said = await answer(
        store,
        schema,
        codeDocuments[asked.length - 1]!,
        Object.fromEntries(asked.map((code, n) => [`c${n}`, code]))
      )
    } catch (error) {
      if (out.size && paceOut(error)) break
      throw error
    }
    asked.forEach((code, n) => {
      const value = said[`c${n}`]
      if (value === null)
        out.set(code, {
          state: 'missing',
          percent: null,
          startsAt: null,
          endsAt: null
        })
      const found = z.object({ codeDiscount: discount }).safeParse(value)
      if (!found.success) return
      const { state, percent, startsAt, endsAt } = found.data.codeDiscount
      out.set(code, { state, percent, startsAt, endsAt })
    })
  }
  return out
}

export type StoreCode = CodeNow & { code: string; summary: string }

/** The store's own codes that work now or start later, newest first. */
export async function readStoreCodes(
  store: ShopifyStore,
  first = 50
): Promise<{ codes: StoreCode[]; more: boolean }> {
  const { discountNodes } = await answer(
    store,
    z.object({
      discountNodes: z.object({
        nodes: z.array(z.unknown()),
        pageInfo: z.object({ hasNextPage: z.boolean() })
      })
    }),
    storeCodesDocument,
    { first }
  )
  return {
    codes: discountNodes.nodes.flatMap((node) => {
      const found = z.object({ discount }).safeParse(node)
      if (!found.success || !found.data.discount.code) return []
      const { code, ...rest } = found.data.discount
      return [{ ...rest, code }]
    }),
    more: discountNodes.pageInfo.hasNextPage
  }
}

export type FoundProduct = {
  title: string
  /** active, draft, archived or unlisted, as the store has it. */
  status: string
  /** What the store writes about it, such as what it is made of. */
  description: string | null
  url: string | null
  stock: number | null
  price: number
  compareAt: number | null
  currency: string
  variants: {
    title: string
    price: number
    canBuy: boolean
    left: number | null
  }[]
}

/**
 * The owner's words as a product search: letters, digits and dashes only,
 * so nothing in them is read as one of Shopify's filters.
 */
export const searchWords = (question: string) =>
  question
    .normalize('NFC')
    .replace(/[^\p{L}\p{N}-]+/gu, ' ')
    .split(' ')
    .map((word) => word.replace(/^-+/, ''))
    .filter((word) => word && !/^(and|or|not)$/i.test(word))
    .slice(0, 8)
    .join(' ')
    .slice(0, 200)

export async function searchProducts(
  store: ShopifyStore,
  question: string,
  first = 10
): Promise<{ products: FoundProduct[]; more: boolean }> {
  const words = searchWords(question)
  if (!words) return { products: [], more: false }
  const node = z.object({
    title: z.string(),
    status: z.string().toLowerCase(),
    description: z.string().nullish(),
    onlineStoreUrl: z.string().nullish(),
    totalInventory: z.number().int(),
    tracksInventory: z.boolean(),
    priceRangeV2: prices,
    compareAtPriceRange: compareAt,
    variants: z.object({
      nodes: z.array(
        z.object({
          title: z.string(),
          price: amount,
          availableForSale: z.boolean(),
          inventoryQuantity: z.number().int().nullish()
        })
      )
    })
  })
  const { products } = await answer(
    store,
    z.object({
      products: z.object({
        nodes: z.array(z.unknown()),
        pageInfo: z.object({ hasNextPage: z.boolean() })
      })
    }),
    searchDocument,
    { first, words }
  )
  return {
    products: products.nodes.flatMap((n) => {
      const p = node.safeParse(n)
      if (!p.success) return []
      return [
        {
          title: p.data.title.slice(0, 200),
          status: p.data.status,
          description: p.data.description?.trim().slice(0, 800) || null,
          url: p.data.onlineStoreUrl ?? null,
          stock: p.data.tracksInventory ? p.data.totalInventory : null,
          price: p.data.priceRangeV2.minVariantPrice.amount,
          compareAt: compareAtOf(
            p.data.priceRangeV2,
            p.data.compareAtPriceRange
          ),
          currency: p.data.priceRangeV2.minVariantPrice.currencyCode,
          variants: p.data.variants.nodes.map((v) => ({
            title: v.title.slice(0, 100),
            price: v.price,
            canBuy: v.availableForSale,
            left: v.inventoryQuantity ?? null
          }))
        }
      ]
    }),
    more: products.pageInfo.hasNextPage
  }
}
