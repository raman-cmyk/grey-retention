import type { Direction } from '@/features/onboarding/choices'
import { mixKinds, offerShareCap, wholeMix, type MixKind } from './mix'
import type { ResultLine } from './read-model'

/**
 * The owner's own mix (ONB-NEW-001, Growth in setup): out of every 10
 * emails, how many offer, product, education and story emails he wants. It
 * takes the place of the learned mix, never of the plan's rules: offers
 * stay within `offerShareCap` and what the plan can hold.
 */
export const maxOffersOfTen = Math.floor(10 * offerShareCap + 1e-9)

/** Emails added to offers, out of 10, in a slow month. */
const slowShift = 2
/** A month this far below the one before it is slow. */
const slowBelow = 0.8
/** Emails with read orders each month needs before it says anything. */
const emailsNeeded = 3
const dayMs = 86_400_000

/**
 * Whether the last 30 days' email sales are well below the 30 before:
 * from real sent emails whose results are final and whose orders were
 * read, at least three in each month. Too little to say is not slow.
 */
export function slowMonth(lines: readonly ResultLine[], now: number) {
  const month = (from: number, to: number) => {
    const sales = lines.flatMap((l) => {
      const at = l.sentAt ? Date.parse(l.sentAt) : NaN
      const revenue = l.totals?.revenue
      return l.status === 'sent' &&
        l.final &&
        !l.sample &&
        at > now - from * dayMs &&
        at <= now - to * dayMs &&
        typeof revenue === 'number' &&
        Number.isFinite(revenue)
        ? [revenue]
        : []
    })
    return sales.length >= emailsNeeded
      ? sales.reduce((sum, r) => sum + r, 0)
      : null
  }
  const [last, before] = [month(30, 0), month(60, 30)]
  return last !== null && before !== null && last < before * slowBelow
}

/** The owner's mix for `emails` emails; `slow` moves two of ten to offers. */
export function chosenMix(
  mix: Direction['mix'],
  {
    emails,
    maxOffers,
    slow = false
  }: { emails: number; maxOffers: number; slow?: boolean }
): Record<MixKind, number> {
  const ten = { ...mix }
  if (slow)
    for (let i = 0; i < slowShift && ten.offer < maxOffersOfTen; i++) {
      const from = mixKinds
        .filter((k) => k !== 'offer')
        .reduce((a, b) => (ten[b] > ten[a] ? b : a))
      if (ten[from] < 1) break
      ten[from]--
      ten.offer++
    }
  return wholeMix(ten, emails, maxOffers)
}
