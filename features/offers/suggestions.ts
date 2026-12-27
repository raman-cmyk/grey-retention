import { discoverOffers } from './discovery'
import { maxOfferLabel, type ShopperOfferKind } from './plan'

/** The kinds of offer the owner can add: a percent is a discount code. */
export type OfferType = 'percent' | ShopperOfferKind

/**
 * An offer GROS found on the store's website or in its emails, ready to
 * add. Nothing is added by itself: the owner checks it and says what it
 * costs (POP-OFFER-202).
 */
export type OfferSuggestion = {
  key: string
  type: OfferType
  /** The words shoppers would see; a percent's are made from its number. */
  label: string
  percent: number | null
  code: string | null
}

const typeOf: Record<string, OfferType> = {
  percent: 'percent',
  amount: 'amount',
  shipping: 'shipping',
  gift: 'gift'
}

/** At most four, each different, none the store already added. */
export function offerSuggestions(
  texts: readonly string[],
  have: { labels: readonly string[]; codes: readonly string[] }
): OfferSuggestion[] {
  const labels = new Set(have.labels.map((l) => l.toLowerCase()))
  const codes = new Set(have.codes.map((c) => c.toUpperCase()))
  const out: OfferSuggestion[] = []
  for (const text of texts)
    for (const found of discoverOffers(text)) {
      const type = typeOf[found.kind]
      if (!type || out.length >= 4) continue
      // "Up to 40% off" is a sale's best case, never what one code gives.
      const percent =
        type === 'percent'
          ? Number(/^(\d{1,2}|100)% off$/i.exec(found.label)?.[1] ?? NaN)
          : null
      if (percent !== null && !(percent >= 1)) continue
      // "On orders over $50" is part of the offer, never left out.
      const over = /(?:over|above)\s*([$£€]\s?\d+(?:\.\d{1,2})?)/i.exec(
        found.terms
      )?.[1]
      const label =
        percent !== null
          ? `${percent}% off`
          : `${found.label.trim()}${over && type !== 'gift' && !found.label.includes(over) ? ` over ${over}` : ''}`
      if (percent === null && (label.length > maxOfferLabel || /%/.test(label)))
        continue
      if (labels.has(label.toLowerCase())) continue
      if (found.code && codes.has(found.code.toUpperCase())) continue
      labels.add(label.toLowerCase())
      out.push({ key: found.key, type, label, percent, code: found.code })
    }
  return out
}
