/**
 * Every question GROS may ask a Shopify store: fixed reads, no variables in
 * the text, nothing a model or a user writes. Both transports refuse any
 * other text (`isStoreRead`). The one thing GROS may change is at the end:
 * making a discount code (`isStoreChange`, OFFER-CODES-001). Checked against
 * the Admin API's own schema on 27 and 30 December 2026.
 */

/** The Admin API version these reads are written for. */
export const shopifyApiVersion = '2026-10'

export const shopDocument = `query GrosShop {
  shop { name myshopifyDomain currencyCode primaryDomain { host } }
}`

/**
 * 50 a page: about eleven points each, under Shopify's 1,000 a question.
 * The newest first: a store too large to read in one go still gives its
 * new arrivals, and its orders name what sells.
 */
export const productPageSize = 50
export const productsDocument = `query GrosProducts($first: Int!, $after: String) {
  products(first: $first, after: $after, query: "status:active", sortKey: ID, reverse: true) {
    nodes {
      legacyResourceId
      title
      onlineStoreUrl
      publishedAt
      createdAt
      totalInventory
      tracksInventory
      variantsCount { count }
      featuredMedia { preview { image { url } } }
      priceRangeV2 { minVariantPrice { amount currencyCode } maxVariantPrice { amount } }
      compareAtPriceRange { minVariantCompareAtPrice { amount } maxVariantCompareAtPrice { amount } }
    }
    pageInfo { hasNextPage endCursor }
  }
}`

/** The hourly check: the saved products by id, only what changes. */
export const stockPageSize = 100
export const stockDocument = `query GrosStock($ids: [ID!]!) {
  nodes(ids: $ids) {
    ... on Product {
      legacyResourceId
      status
      onlineStoreUrl
      totalInventory
      tracksInventory
      priceRangeV2 { minVariantPrice { amount currencyCode } }
    }
  }
}`

/** Whether products at zero stock can still be bought (pre-orders). */
export const sellablePageSize = 10
export const sellableDocument = `query GrosSellable($ids: [ID!]!) {
  nodes(ids: $ids) {
    ... on Product {
      legacyResourceId
      variants(first: 50) { nodes { availableForSale } }
    }
  }
}`

const discountFields = `__typename
      ... on DiscountCodeBasic {
        title status startsAt endsAt summary usageLimit asyncUsageCount codesCount { count }
        customerGets { value { __typename ... on DiscountPercentage { percentage } } }
      }
      ... on DiscountCodeFreeShipping { title status startsAt endsAt summary }
      ... on DiscountCodeBxgy { title status startsAt endsAt summary }
      ... on DiscountCodeApp { title status startsAt endsAt }`

/** The owner's codes, several a question: `c0`, `c1`… */
export const codesPerQuestion = 10
export const codeDocuments = Array.from(
  { length: codesPerQuestion },
  (_, i) => {
    const n = i + 1
    const each = Array.from({ length: n }, (_, k) => k)
    return `query GrosCodes${n}(${each.map((k) => `$c${k}: String!`).join(', ')}) {
${each.map((k) => `  c${k}: codeDiscountNodeByCode(code: $c${k}) { codeDiscount { ${discountFields} } }`).join('\n')}
}`
  }
)

/** The store's own working codes, the newest first. */
export const storeCodesDocument = `query GrosStoreCodes($first: Int!) {
  discountNodes(first: $first, query: "method:code status:active,scheduled", sortKey: CREATED_AT, reverse: true) {
    nodes {
      discount {
        ${discountFields}
        ... on DiscountCodeBasic { codes(first: 1) { nodes { code } } }
        ... on DiscountCodeFreeShipping { codes(first: 1) { nodes { code } } }
        ... on DiscountCodeBxgy { codes(first: 1) { nodes { code } } }
        ... on DiscountCodeApp { codes(first: 1) { nodes { code } } }
      }
    }
    pageInfo { hasNextPage }
  }
}`

/** Products by words in their title, for the owner's questions in chat. */
export const searchDocument = `query GrosProductSearch($first: Int!, $words: String!) {
  products(first: $first, query: $words, sortKey: RELEVANCE) {
    nodes {
      legacyResourceId
      title
      status
      description(truncateAt: 800)
      onlineStoreUrl
      totalInventory
      tracksInventory
      priceRangeV2 { minVariantPrice { amount currencyCode } maxVariantPrice { amount } }
      compareAtPriceRange { minVariantCompareAtPrice { amount } maxVariantCompareAtPrice { amount } }
      variants(first: 10) { nodes { title price availableForSale inventoryQuantity } }
    }
    pageInfo { hasNextPage }
  }
}`

/** Whether a code by this name is the very code GROS was to make. */
export const madeCodeDocument = `query GrosMadeCode($code: String!) {
  codeDiscountNodeByCode(code: $code) {
    codeDiscount {
      ... on DiscountCodeBasic {
        appliesOncePerCustomer usageLimit
        minimumRequirement { __typename }
        context { __typename }
        customerGets { items { __typename } }
      }
    }
  }
}`

const reads = new Set([
  madeCodeDocument,
  shopDocument,
  productsDocument,
  stockDocument,
  sellableDocument,
  storeCodesDocument,
  searchDocument,
  ...codeDocuments
])

/** The only questions either transport sends to Shopify. */
export const isStoreRead = (document: string) => reads.has(document)

/**
 * OFFER-CODES-001: a new percent-off code. Needs `write_discounts`. It only
 * adds one: no text here can change, end or delete anything in the store.
 */
export const makeCodeDocument = `mutation GrosMakeCode($basicCodeDiscount: DiscountCodeBasicInput!) {
  discountCodeBasicCreate(basicCodeDiscount: $basicCodeDiscount) {
    codeDiscountNode { id }
    userErrors { field code }
  }
}`

/** The only change GROS sends to Shopify, through `StoreChanges.change`. */
export const isStoreChange = (document: string) => document === makeCodeDocument
