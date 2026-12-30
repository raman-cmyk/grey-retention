import 'server-only'
import {
  codeDocuments,
  isStoreChange,
  isStoreRead,
  madeCodeDocument,
  productsDocument,
  searchDocument,
  sellableDocument,
  shopDocument,
  stockDocument,
  storeCodesDocument
} from './documents'
import type { ShopifyStore } from './key-store'

/** The sample store's key: only these connect it, and only locally. */
export const sampleShop = {
  domain: 'cedar-lane-sample.myshopify.com',
  clientId: 'a'.repeat(32),
  clientSecret: 'shpss_sample0000000000000000000000'
}

type Item = {
  id: string
  title: string
  path: string
  image: string | null
  price: number
  compareAt?: number
  stock: number | null
  /** Sold on when none are left (a pre-order). */
  preorder?: boolean
}

/** The same products as the sample Klaviyo events (recorded-catalog.ts). */
const items: Item[] = [
  {
    id: '7001',
    title: 'Field Overshirt',
    path: 'field-overshirt',
    image: 'field-overshirt',
    price: 89,
    stock: 24
  },
  {
    id: '7002',
    title: 'Weekend Knit',
    path: 'weekend-knit',
    image: 'weekend-knit',
    price: 120,
    compareAt: 240,
    stock: 7
  },
  {
    id: '7003',
    title: 'Canvas Tote',
    path: 'canvas-tote',
    image: 'canvas-tote',
    price: 45,
    stock: 0
  },
  {
    id: '7004',
    title: 'Merino Beanie',
    path: 'merino-beanie',
    image: 'merino-beanie',
    price: 32,
    stock: 0,
    preorder: true
  },
  {
    id: '7005',
    title: 'Trail Socks',
    path: 'trail-socks',
    image: 'trail-socks',
    price: 18.5,
    stock: null
  }
]
const percentCode = (
  code: string,
  percentage: number,
  status = 'ACTIVE',
  endsAt = status === 'EXPIRED' ? '2026-11-30T23:59:59Z' : null
) => ({
  __typename: 'DiscountCodeBasic',
  title: code,
  status,
  startsAt: '2026-01-01T00:00:00Z',
  endsAt,
  summary: `${percentage * 100}% off entire order`,
  usageLimit: null,
  asyncUsageCount: 0,
  codesCount: { count: 1 },
  customerGets: { value: { __typename: 'DiscountPercentage', percentage } },
  codes: { nodes: [{ code }] }
})
const codes = [
  percentCode('WELCOME10', 0.1),
  percentCode('SAVE20', 0.15),
  percentCode('BFCM25', 0.25, 'EXPIRED'),
  {
    __typename: 'DiscountCodeFreeShipping',
    title: 'SHIPFREE',
    status: 'ACTIVE',
    startsAt: '2026-01-01T00:00:00Z',
    endsAt: null,
    summary: 'Free shipping on all products',
    codes: { nodes: [{ code: 'SHIPFREE' }] }
  }
]

/** Codes made in this store: every request opens the store anew. */
const kept = globalThis as {
  grosSampleCodes?: ReturnType<typeof percentCode>[]
}
const madeCodes = () => (kept.grosSampleCodes ??= [])

/**
 * A made-up store that answers the fixed reads the way Shopify does, for
 * tests and the local app. It calls nothing; a code made in it lives only
 * in this process.
 */
export class SampleShopifyStore implements ShopifyStore {
  readonly asked: string[] = []
  constructor(private readonly website = 'cedar-lane.example') {}

  private node(item: Item) {
    const money = (amount: number) => ({
      amount: amount.toFixed(2),
      currencyCode: 'USD'
    })
    return {
      legacyResourceId: item.id,
      title: item.title,
      status: 'ACTIVE',
      onlineStoreUrl: `https://${this.website}/products/${item.path}`,
      publishedAt: '2025-03-01T10:00:00Z',
      createdAt: '2025-02-20T10:00:00Z',
      totalInventory: item.stock ?? 0,
      tracksInventory: item.stock !== null,
      variantsCount: { count: 1 },
      featuredMedia: item.image
        ? {
            preview: {
              image: {
                url: `https://${this.website}/cdn/shop/files/${item.image}.jpg`
              }
            }
          }
        : null,
      priceRangeV2: {
        minVariantPrice: money(item.price),
        maxVariantPrice: money(item.price)
      },
      compareAtPriceRange: item.compareAt
        ? {
            minVariantCompareAtPrice: money(item.compareAt),
            maxVariantCompareAtPrice: money(item.compareAt)
          }
        : null,
      variants: {
        nodes: [
          {
            title: 'Default Title',
            price: item.price.toFixed(2),
            availableForSale: item.stock !== 0 || !!item.preorder,
            inventoryQuantity: item.stock ?? 0
          }
        ]
      }
    }
  }

  async ask(document: string, variables: Record<string, unknown> = {}) {
    if (!isStoreRead(document)) throw new Error('Only the fixed store reads')
    this.asked.push(document)
    const pageInfo = { hasNextPage: false, endCursor: null }
    if (document === shopDocument)
      return {
        shop: {
          name: 'Cedar Lane (sample store)',
          myshopifyDomain: sampleShop.domain,
          currencyCode: 'USD',
          primaryDomain: { host: this.website }
        }
      }
    if (document === productsDocument)
      return {
        products: { nodes: items.map((i) => this.node(i)), pageInfo }
      }
    if (document === stockDocument || document === sellableDocument)
      return {
        nodes: (variables.ids as string[]).map((gid) => {
          const item = items.find((i) => gid.endsWith(`/${i.id}`))
          return item ? this.node(item) : null
        })
      }
    if (document === searchDocument) {
      const words = String(variables.words).toLowerCase().split(' ')
      return {
        products: {
          nodes: items
            .filter((i) =>
              words.every((w) => i.title.toLowerCase().includes(w))
            )
            .map((i) => this.node(i)),
          pageInfo
        }
      }
    }
    if (document === storeCodesDocument)
      return {
        discountNodes: {
          nodes: [...madeCodes(), ...codes]
            .filter((c) => c.status !== 'EXPIRED')
            .map((discount) => ({ discount })),
          pageInfo
        }
      }
    if (document === madeCodeDocument) {
      const made = madeCodes().some((c) => c.title === variables.code)
      return {
        codeDiscountNodeByCode: {
          codeDiscount: {
            appliesOncePerCustomer: made,
            usageLimit: null,
            minimumRequirement: null,
            context: { __typename: 'DiscountBuyerSelectionAll' },
            customerGets: { items: { __typename: 'AllDiscountItems' } }
          }
        }
      }
    }
    if (codeDocuments.includes(document))
      return Object.fromEntries(
        Object.entries(variables).map(([key, code]) => {
          const found = [...madeCodes(), ...codes].find(
            (c) => c.title.toUpperCase() === String(code).toUpperCase()
          )
          return [key, found ? { codeDiscount: found } : null]
        })
      )
    throw new Error('The sample store does not know this read')
  }

  async change(document: string, variables: Record<string, unknown>) {
    if (!isStoreChange(document)) throw new Error('Only the fixed store change')
    this.asked.push(document)
    const { code, customerGets, endsAt } = variables.basicCodeDiscount as {
      code: string
      customerGets: { value: { percentage: number } }
      endsAt: string | null
    }
    const same = (c: { title: string }) =>
      c.title.toUpperCase() === code.toUpperCase()
    const taken = [...madeCodes(), ...codes].some(same)
    if (!taken)
      madeCodes().unshift(
        percentCode(code, customerGets.value.percentage, 'ACTIVE', endsAt)
      )
    return {
      discountCodeBasicCreate: {
        codeDiscountNode: taken
          ? null
          : { id: 'gid://shopify/DiscountCodeNode/1' },
        userErrors: taken
          ? [{ field: ['basicCodeDiscount', 'code'], code: 'TAKEN' }]
          : []
      }
    }
  }
}
