import { z } from 'zod'
import type { CloneCategoryMap } from './clone-plan-gates'

const sourceSchema = z.strictObject({
  site: z.url(),
  products: z
    .array(
      z.object({
        id: z.union([z.string(), z.number()]),
        handle: z.string().min(1),
        product_type: z.string().default(''),
        tags: z.array(z.string()).default([])
      })
    )
    .max(10000),
  catalog: z
    .array(z.object({ id: z.string(), url: z.url(), active: z.boolean() }))
    .max(10000)
})
const host = (value: string) =>
  new URL(value).hostname.toLowerCase().replace(/^www\./, '')
/** Import observed Shopify classifications only. Titles and marketing tags are never guessed into categories. */
export function seedCloneCategoryMap(
  tenantId: string,
  raw: z.input<typeof sourceSchema>
) {
  z.uuid().parse(tenantId)
  const source = sourceSchema.parse(raw)
  const categories = new Map<
    string,
    { productIds: string[]; evidence: string[] }
  >()
  const unassigned: { productId: string; reason: string }[] = []
  const observed: {
    productId: string
    sourceId: string
    type: string
    tags: string[]
  }[] = []
  for (const product of source.catalog.filter((p) => p.active)) {
    if (host(product.url) !== host(source.site))
      throw Error('clone_category_source_store_mismatch')
    const handle = /^\/products\/([^/]+)\/?$/.exec(
      new URL(product.url).pathname
    )?.[1]
    const matches = source.products.filter((p) => p.handle === handle)
    if (matches.length !== 1) {
      unassigned.push({
        productId: product.id,
        reason: 'No unique Shopify product URL match.'
      })
      continue
    }
    const match = matches[0],
      type = match.product_type.trim()
    observed.push({
      productId: product.id,
      sourceId: String(match.id),
      type,
      tags: match.tags
    })
    if (!type) {
      unassigned.push({
        productId: product.id,
        reason:
          'Shopify product_type is blank; owner category assignment required.'
      })
      continue
    }
    const entry = categories.get(type) ?? { productIds: [], evidence: [] }
    entry.productIds.push(product.id)
    entry.evidence.push('Shopify ' + String(match.id) + ' product_type=' + type)
    categories.set(type, entry)
  }
  const map: CloneCategoryMap = {
    tenantId,
    categories: [...categories].map(([name, value]) => ({ name, ...value })),
    approval: null
  }
  return { map, unassigned, observed }
}
