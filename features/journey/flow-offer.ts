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

const lastingCodes = (codes: readonly DiscountCode[]) =>
  codes.filter(({ expiresAt }) => expiresAt === null)

export function flowOffer(
  step: FlowStep,
  /** Codes that work now and are within the owner's max discount. */
  eligible: readonly DiscountCode[],
  /** What an earlier claim of this email chose: it stays while it works. */
  before?: OfferDirection
): OfferDirection {
  const plan = recipeStep(step)?.offer
  if (!plan) return noFlowOffer
  const lasting = lastingCodes(eligible)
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

/** What the owner reads above an email that should carry a discount. */
export type MissingOffer = {
  /** The code GROS would use now; null: the store has none that fits. */
  code: { code: string; percent: number } | null
  /** Why none fits, in the owner's words. */
  why: string | null
}
/** Null: this email is meant to go without, or carries its discount. */
export function missingOffer(
  step: FlowStep,
  eligible: readonly DiscountCode[],
  /** The offer of its last claim; the saved email may still go without. */
  made: OfferDirection | undefined,
  html: string
): MissingOffer | null {
  if (!recipeStep(step)?.offer) return null
  const codes = eligible.map(({ code }) => code)
  if (made?.kind === 'percent') codes.push(made.code)
  if (codes.some((code) => html.toUpperCase().includes(code.toUpperCase())))
    return null
  const now = flowOffer(step, eligible)
  return now.kind === 'percent'
    ? { code: { code: now.code, percent: now.percent }, why: null }
    : {
        code: null,
        why: eligible.length
          ? 'Every code in GROS has an end date, and this flow keeps sending.'
          : 'GROS has no working code within your max discount.'
      }
}
