import {
  giving,
  offerCode,
  offerLabel,
  type PopupContent,
  type PopupOffer
} from '../content'
import {
  minDays,
  minViews,
  splitZ,
  srmZ,
  winProbability,
  type Counts,
  type Decision
} from '../experiment'
import { groupContent } from '../groups'
import { codeOffer, shopperOffer, type OfferInputs } from '../offer-pick'

/**
 * POP-OFFER-TEST-001: the owner tests the live popup's offer (side a)
 * against another one the store may give (side b). Pure rules and words;
 * the split, the counting and the maths are the popup tests' own
 * (`../experiment`). A result never changes the popup: the owner chooses.
 */

export type GivenOffer = Exclude<PopupOffer, { mode: 'none' }>
export type SideKey = 'a' | 'b'

/** What one side is given, as the test keeps it (never sent to a visitor). */
export type TestOffer = {
  /** Null: this side gives nothing. */
  reward: Record<string, unknown> | null
  label: string
  /** The code is shown on screen; otherwise GROS's welcome email sends it. */
  showCode: boolean
}

/** Orders of the people who signed up on one side. */
export type SideOrders = { people: number; orders: number; value: number }
export type TestOrders = {
  a: SideOrders
  b: SideOrders
  currency: string | null
}

export const noOfferLabel = 'No offer'
export const sideLabel = (offer: PopupOffer) =>
  offerLabel(offer) ?? noOfferLabel

/** The offers he can put against the live one: approved, and not the same words. */
export function secondOffers(
  live: PopupOffer,
  inputs: Pick<OfferInputs, 'codes' | 'offers'>
): GivenOffer[] {
  const seen = new Set([sideLabel(live).toLowerCase()])
  return [
    ...inputs.codes.map(codeOffer),
    ...(inputs.offers ?? []).map(shopperOffer)
  ].filter((offer) => {
    const label = sideLabel(offer).toLowerCase()
    if (seen.has(label)) return false
    seen.add(label)
    return true
  })
}

/** The offer's id, for a link and for the server to look up again. */
export const givenId = (offer: GivenOffer) =>
  offer.mode === 'code' ? offer.codeId : offer.offerId

/**
 * The same popup with the second offer. `live` is the content as visitors
 * get it. A code is emailed only when the live popup's own code is, because
 * only then is GROS's welcome email known to be on; else it is shown.
 */
export function secondContent(
  live: PopupContent,
  offer: GivenOffer
): PopupContent {
  const { groups, ...alone } = live
  const words = groupContent(alone, { group: 'leaving', offer, over: null })
  const emailed =
    live.success?.showCode === false && offerCode(live.offer) !== null
  return {
    ...giving(words, offer, groups),
    success: { showCode: !emailed }
  }
}

/**
 * True when the second version still names the first offer's percent, in
 * words GROS does not write (a question, the style's own text): a visitor
 * would read two offers.
 */
export function namesFirstOffer(
  live: PopupOffer,
  offer: GivenOffer,
  markup: string
): boolean {
  if (live.mode !== 'code') return false
  if (offer.mode === 'code' && offer.percent === live.percent) return false
  const text = markup.replace(/<[^>]*>/g, ' ')
  return new RegExp(`(?<!\\d)${live.percent}\\s?%`).test(text)
}

export const offerSummary = (a: PopupOffer, b: GivenOffer) =>
  `Offer: “${sideLabel(b)}” against “${sideLabel(a)}”`

export type StartProblem =
  'off' | 'changed' | 'klaviyo' | 'no_offers' | 'not_allowed'

/** Why a test cannot start now; null when it can. */
export function startProblem(input: {
  status: string
  revision: number
  publishedRevision: number | null
  klaviyoLive: boolean
  choices: number
  canEdit: boolean
}): StartProblem | null {
  if (!input.canEdit) return 'not_allowed'
  if (input.status !== 'published') return 'off'
  // Counted by GROS's own line on the store, never in a Klaviyo form.
  if (input.klaviyoLive) return 'klaviyo'
  if (input.revision !== input.publishedRevision) return 'changed'
  return input.choices ? null : 'no_offers'
}

export const problemWords: Record<StartProblem, string> = {
  off: 'Your popup is off. Turn it on first, then test two offers.',
  changed:
    'This popup has changes that are not live yet. Go live with them first.',
  klaviyo:
    'Klaviyo shows this popup, so GROS cannot split its visitors. Go live with it from GROS first.',
  no_offers:
    'You have only one offer that works now. Add a second one in Brand, under Offers.',
  not_allowed: 'Only the owner or an admin can start a test.'
}

/** The end of an offer test in the owner's words, from the shared rules. */
export function offerEnd(
  decision: Exclude<Decision, { action: 'continue' }>,
  counts: Counts,
  a: string,
  b: string
): { status: 'won' | 'lost' | 'stopped'; reason: string } {
  // An uneven split says nothing about the offers.
  if (decision.action === 'stop' && splitZ(counts.viewsA, counts.viewsB) > srmZ)
    return {
      status: 'stopped',
      reason:
        'Visitors were not split evenly, so GROS stopped the test. Its numbers cannot be trusted.'
    }
  // The shared rules stop a much weaker side early, and every test after
  // four weeks: neither is an answer without enough visitors.
  if (Math.min(counts.viewsA, counts.viewsB) < minViews)
    return {
      status: 'stopped',
      reason:
        decision.action === 'stop'
          ? `Far fewer people signed up with ${b}, so GROS stopped the test early.`
          : 'Too few visitors in four weeks to say which offer is better.'
    }
  if (decision.action === 'promote')
    return { status: 'won', reason: `${b} got more sign-ups.` }
  return {
    status: 'lost',
    reason:
      decision.probability <= 1 - winProbability
        ? `${a} got more sign-ups.`
        : 'After four weeks both offers did about the same.'
  }
}

export type TestStatus = 'running' | 'won' | 'lost' | 'stopped'

/** Which side did better: only from an answer that is clear enough. */
export function winnerOf(
  status: TestStatus,
  probability: number | null
): SideKey | null {
  if (status === 'won') return 'b'
  if (status !== 'lost' || probability === null) return null
  return probability <= 1 - winProbability ? 'a' : null
}

const dayMs = 86_400_000
export const daysIn = (startedAt: string, now = new Date()) =>
  Math.max(0, Math.floor((now.getTime() - Date.parse(startedAt)) / dayMs))

/** What a running test waits for. */
export function waitingWords(
  test: { startedAt: string; viewsA: number; viewsB: number },
  now = new Date()
): string {
  const fewest = Math.min(test.viewsA, test.viewsB)
  const days = daysIn(test.startedAt, now)
  if (fewest < minViews) return `${fewest} of ${minViews} visitors on each side`
  if (days < minDays)
    return `${minDays - days} more ${minDays - days === 1 ? 'day' : 'days'} to be fair`
  return 'Too close to call so far'
}

/** "10% off vs Free shipping, 6 days in" */
export function runningWords(
  a: string,
  b: string,
  startedAt: string,
  now = new Date()
) {
  const days = daysIn(startedAt, now)
  return `${a} vs ${b}, ${days === 0 ? 'started today' : `${days} ${days === 1 ? 'day' : 'days'} in`}`
}

/**
 * A bigger percent nearly always gets more sign-ups, and costs more on each
 * order: said only then, beside the orders.
 */
export function biggerDiscountWon(
  winner: SideKey | null,
  a: TestOffer,
  b: TestOffer
): boolean {
  const percent = (o: TestOffer) => Number(o.reward?.percent ?? NaN)
  const [win, lose] = winner === 'a' ? [a, b] : [b, a]
  return winner !== null && percent(win) > percent(lose)
}
