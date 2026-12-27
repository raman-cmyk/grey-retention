import {
  offerWithinLimit,
  type OfferPlan,
  type ShopperOffer
} from '@/features/offers/plan'
import { bestCode, type OfferCode } from './autosetup'
import type { PopupOffer } from './content'

/**
 * POP-OFFER-202 (owner decision, 27 Dec 2026): "the offer we selected for a
 * new visitor, that is what they should get, that should be decided during
 * the onboarding". The pure rules that put that offer in a popup.
 */

export type NewVisitor =
  /** Nothing confirmed yet (a store set up before POP-OFFER-202). */
  | { state: 'unset' }
  /** The owner chose to give new visitors no offer. */
  | { state: 'none' }
  /** What they chose ended, was removed or is now above their limit. */
  | { state: 'gone' }
  | { state: 'offer'; offer: Exclude<PopupOffer, { mode: 'none' }> }

/** What a popup may offer now: approved codes, other offers and the pick. */
export type OfferInputs = {
  codes: readonly OfferCode[]
  offers?: readonly ShopperOffer[]
  newVisitor?: NewVisitor
}

export const codeOffer = (c: OfferCode) =>
  ({ mode: 'code', codeId: c.id, code: c.code, percent: c.percent }) as const

export const shopperOffer = (o: ShopperOffer) =>
  ({
    mode: 'offer',
    offerId: o.id,
    kind: o.kind,
    label: o.label,
    code: o.code
  }) as const

/** The saved plan as the popups use it; `codes` are the approved ones. */
export function newVisitorFrom(
  codes: readonly OfferCode[],
  offers: readonly ShopperOffer[],
  plan: OfferPlan | null
): NewVisitor {
  if (!plan) return { state: 'unset' }
  const choice = plan.newVisitor
  if (choice.kind === 'none') return { state: 'none' }
  if (choice.kind === 'code') {
    const code = codes.find((c) => c.id === choice.id)
    return code ? { state: 'offer', offer: codeOffer(code) } : { state: 'gone' }
  }
  const offer = offers.find((o) => o.id === choice.id)
  return offer && offerWithinLimit(offer, plan.maxCost)
    ? { state: 'offer', offer: shopperOffer(offer) }
    : { state: 'gone' }
}

/** The ids a popup may go live with. */
export const approvedOfferIds = (inputs: OfferInputs): Set<string> =>
  new Set([
    ...inputs.codes.map((c) => c.id),
    ...(inputs.offers ?? []).map((o) => o.id)
  ])

/** The saved offer or code behind a popup's offer; null for none. */
export const offerIdOf = (offer: PopupOffer): string | null =>
  offer.mode === 'code'
    ? offer.codeId
    : offer.mode === 'offer'
      ? offer.offerId
      : null

const same = (a: PopupOffer, b: PopupOffer) =>
  offerIdOf(a) === offerIdOf(b) &&
  (a.mode !== 'code' || (b.mode === 'code' && a.percent === b.percent)) &&
  (a.mode !== 'offer' || (b.mode === 'offer' && a.label === b.label))

/**
 * What this popup gives. The new visitor's offer, unless the owner picked
 * another for this popup. A popup that is live exactly as saved keeps what
 * shoppers already see until the owner changes it. Before anything was
 * confirmed: a usable code stays, else the best one, as before.
 */
export function popupOffer(
  offer: PopupOffer,
  inputs: OfferInputs,
  options: {
    /** The style shows an offer (cards, reward line). */
    needs: boolean
    /** Live exactly as saved. */
    live?: boolean
    now?: Date
  }
): PopupOffer {
  const id = offerIdOf(offer)
  const usable = id !== null && approvedOfferIds(inputs).has(id)
  const fine = usable || (offer.mode === 'none' && !options.needs)
  if (fine && (options.live || offer.picked)) return offer
  const pick = inputs.newVisitor ?? { state: 'unset' as const }
  const wants = offer.mode !== 'none' || options.needs
  if (pick.state === 'unset') {
    if (usable || !wants) return offer
    const best = bestCode(inputs.codes, options.now)
    return best ? codeOffer(best) : { mode: 'none' }
  }
  if (!wants) return offer
  const next: PopupOffer =
    pick.state === 'offer' ? pick.offer : { mode: 'none' }
  return same(offer, next) ? offer : next
}

/** Live exactly as saved: shoppers see what the editor shows. */
export const liveAsSaved = (popup: {
  status: string
  revision: number
  publishedRevision: number | null
}) => popup.status === 'published' && popup.publishedRevision === popup.revision

/** The pick ended and this popup gives nothing instead: the owner chooses again. */
export const lostNewVisitorOffer = (offer: PopupOffer, inputs: OfferInputs) =>
  offer.mode === 'none' && !offer.picked && inputs.newVisitor?.state === 'gone'
