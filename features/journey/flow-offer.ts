import type { OfferDirection } from '@/features/client-design/campaign-direction'
import type { DiscountCode } from '@/features/copy-qa/check'
import { ladderStartPercent } from '@/features/offers/ladder'
import { recipeStep, type FlowStep } from './recipes'

/**
 * FLOW-OFFER-001: which of the store's own codes an email of a flow carries.
 * The flow keeps sending for months, so only a code without an end date
 * fits. GROS never makes one up: no fitting code means no offer, and the
 * reason tells the owner what to add.
 */
export const noFlowOffer: OfferDirection = {
  kind: 'none',
  reason: 'This flow sends without a discount.'
}

/** Codes named for a first order: a returning customer may not be able to use one. */
const forNewcomers = /^(?:welcome(?!-?_?back)|first|newbie|hello|signup|join)/i

export function flowOffer(
  step: FlowStep,
  /** Codes that work now and are within the owner's max discount. */
  eligible: readonly DiscountCode[],
  /** What an earlier claim of this email chose: it stays while it works. */
  before?: OfferDirection
): OfferDirection {
  const plan = recipeStep(step)?.offer
  if (!plan) return noFlowOffer
  const lasting = eligible.filter(({ expiresAt }) => expiresAt === null)
  if (!lasting.length)
    return {
      kind: 'none',
      reason: eligible.length
        ? 'This email should carry a discount, but every code in GROS has an end date and this flow keeps sending. Add a code without an end date under Brand, Offers.'
        : 'This email should carry a discount, but GROS has no working code within the store’s max discount. Set the max discount and add a code without an end date under Brand, Offers.'
    }
  const kept =
    before?.kind === 'percent' &&
    lasting.find(
      ({ code, percent }) => code === before.code && percent === before.percent
    )
  const returning = lasting.filter(({ code }) => !forNewcomers.test(code))
  const sorted = (returning.length ? returning : lasting).toSorted(
    (a, b) => a.percent - b.percent || a.code.localeCompare(b.code)
  )
  const picked =
    kept ||
    (plan.pick === 'highest'
      ? sorted.at(-1)!
      : (sorted.find(({ percent }) => percent >= ladderStartPercent) ??
        sorted.at(-1)!))
  return {
    kind: 'percent',
    code: picked.code,
    percent: picked.percent,
    reason: 'The store’s own code for customers who stayed away.'
  }
}
