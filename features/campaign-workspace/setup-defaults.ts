import type { SetupInput } from './setup-contract'

export type SetupProduct = {
  id: string
  title: string
  unitsSold90d?: number
  /** The owner pushes it first on Brand, whatever it sold. */
  pushedFirst?: boolean
  /** Its catalog photo, small. */
  image?: string
}
/** As many as `setupInputSchema` takes. */
export const mostSetupProducts = 3
export function setupProducts(products: SetupProduct[]) {
  const seen = new Set<string>()
  return products.filter((product) => {
    const title = product.title.trim().toLowerCase().replace(/\s+/g, ' ')
    if (
      seen.has(title) ||
      /^(?:package|shipping|order) protection$/i.test(title)
    )
      return false
    seen.add(title)
    return true
  })
}
/** Without a picked product the store no longer shows: nobody could untick it. */
export function keepListed(input: SetupInput, products: SetupProduct[]) {
  const productIds = input.productIds.filter((id) =>
    products.some((p) => p.id === id)
  )
  return productIds.length === input.productIds.length
    ? input
    : { ...input, productIds }
}
/** What a campaign can be about: pushed first by the owner, then best sellers. */
export function bestSellers(products: SetupProduct[]) {
  return [...setupProducts(products)].sort(
    (a, b) =>
      Number(!!b.pushedFirst) - Number(!!a.pushedFirst) ||
      (b.unitsSold90d ?? 0) - (a.unitsSold90d ?? 0)
  )
}
export function defaultAudience(audiences: { id: string; label: string }[]) {
  return (
    audiences.find(
      (a) => /engaged/i.test(a.label) && /(?:^|[^0-9])90(?![0-9])/.test(a.label)
    )?.id ?? ''
  )
}
export function defaultProducts(products: SetupProduct[], subject: string) {
  const words = subject.toLowerCase().match(/[a-z]{4,}/g) ?? []
  return setupProducts(products)
    .map((p, index) => ({
      ...p,
      index,
      score: words.filter((word) => p.title.toLowerCase().includes(word)).length
    }))
    .sort(
      (a, b) =>
        (b.unitsSold90d ?? 0) - (a.unitsSold90d ?? 0) ||
        b.score - a.score ||
        a.index - b.index
    )
    .slice(0, 3)
    .map((p) => p.id)
}
export const referenceBrief =
  'Use the reference’s layout and selling idea for an original campaign with our selected products. Follow the campaign goal and offer GROS gives you.'
/** Current owner choices for the existing GROS conversation, not a separate model prompt. */
export function setupEditContext(input: SetupInput) {
  return `Selected campaign setup: ${JSON.stringify(input)}\nHelp me change this reference design for our brand. Keep the selected products, audience and date unless I ask to change them. Read the reference layout and our brand sources. Save the revised creative as editable work and show it here. Do not schedule or send.`
}
