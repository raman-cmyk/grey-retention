import { describedMark } from '@/features/segments/rules'
import type { SetupInput } from './setup-contract'

export type SetupProduct = { id: string; title: string; unitsSold90d?: number }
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
/** The store's own Engaged 90 segment, never one described for one purpose. */
export const isEngaged90 = (label: string) =>
  /engaged/i.test(label) &&
  /(?:^|[^0-9])90(?![0-9])/.test(label) &&
  !describedMark.test(label)
export function defaultAudience(audiences: { id: string; label: string }[]) {
  return audiences.find((a) => isEngaged90(a.label))?.id ?? ''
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
