import type { ShopperOffer } from './plan'
import type { ManagedCode } from './source'

/** "$8", "$7.80"; plain "8" while the store's currency is not known. */
export function moneyWords(amount: number, currency: string | null): string {
  const digits = Number.isInteger(amount) ? 0 : 2
  return new Intl.NumberFormat('en-US', {
    ...(currency
      ? { style: 'currency', currency, currencyDisplay: 'narrowSymbol' }
      : {}),
    minimumFractionDigits: digits,
    maximumFractionDigits: digits
  }).format(amount)
}

/**
 * SHOPIFY-ACCESS: why Shopify says this code cannot be given now; null when
 * it can, or when no store is connected.
 */
export function storeProblem(code: ManagedCode): string | null {
  if (code.problem === 'missing') return 'Not found in Shopify'
  if (code.problem === 'ended') return 'Ended in Shopify'
  if (code.problem === 'other') return 'Not a plain percent off in Shopify'
  if (code.problem === 'percent') return `${code.storePercent}% off in Shopify`
  return code.startsAt ? 'Starts later in Shopify' : null
}

/** Every offer the store has, percents first, as one list of cards. */
export type OfferCard = {
  /** What the form sends: "code:…" or "offer:…". */
  value: string
  kind: 'code' | 'offer'
  id: string
  label: string
  code: string | null
  percent: number | null
  cost: number | null
  /** Why the store does not let it be given now. */
  problem: string | null
}

export function offerCards(view: {
  codes: readonly ManagedCode[]
  offers: readonly ShopperOffer[]
}): OfferCard[] {
  return [
    ...[...view.codes]
      .sort((a, b) => a.percent - b.percent || a.code.localeCompare(b.code))
      .map((c) => ({
        value: `code:${c.id}`,
        kind: 'code' as const,
        id: c.id,
        label: `${c.percent}% off`,
        code: c.code,
        percent: c.percent,
        cost: null,
        problem: storeProblem(c)
      })),
    ...view.offers.map((o) => ({
      value: `offer:${o.id}`,
      kind: 'offer' as const,
      id: o.id,
      label: o.label,
      code: o.code,
      percent: null,
      cost: o.cost,
      problem: null
    }))
  ]
}
