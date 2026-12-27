import { describe, expect, it } from 'vitest'
import type { OfferPlan, ShopperOffer } from '@/features/offers/plan'
import { generateContent } from './brand-values'
import { compileTemplate } from './compile'
import {
  offerLabel,
  offerSlotValues,
  parseContent,
  popupPresentationCopy,
  sendsCodeByEmail,
  type PopupOffer
} from './content'
import { buildPopup, publishBlockers, publishPayload } from './build'
import type { OfferCode } from './autosetup'
import { sampleBrand } from './library-preview'
import {
  approvedOfferIds,
  changeOffer,
  codeOffer,
  lostNewVisitorOffer,
  newVisitorFrom,
  planGroups,
  popupOffer,
  shopperOffer,
  withOffers
} from './offer-pick'
import { withDelivery } from './welcome-email'

const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`
const ten = { id: id(1), code: 'WELCOME10', percent: 10, expiresAt: null }
const twenty = { id: id(2), code: 'WELCOME20', percent: 20, expiresAt: null }
const gift: ShopperOffer = {
  id: id(3),
  kind: 'gift',
  label: 'Free lip balm',
  code: 'BALM',
  cost: 3
}
const early: ShopperOffer = {
  id: id(4),
  kind: 'access',
  label: 'Early access',
  code: null,
  cost: 0
}
const plan = (over: Partial<OfferPlan> = {}): OfferPlan => ({
  maxCost: 8,
  neverDiscount: [],
  groups: [],
  newVisitor: { kind: 'offer', id: gift.id },
  revision: 1,
  ...over
})
const inputs = (p: OfferPlan | null) => ({
  codes: [ten, twenty],
  offers: [gift, early],
  newVisitor: newVisitorFrom([ten, twenty], [gift, early], p)
})
const none: PopupOffer = { mode: 'none' }
const needs = { needs: true }

describe('what a new visitor gets (POP-OFFER-202)', () => {
  it('is what the owner confirmed, while it can still be given', () => {
    expect(inputs(plan()).newVisitor).toEqual({
      state: 'offer',
      offer: shopperOffer(gift)
    })
    expect(
      inputs(plan({ newVisitor: { kind: 'code', id: ten.id } })).newVisitor
    ).toEqual({ state: 'offer', offer: codeOffer(ten) })
    expect(inputs(plan({ newVisitor: { kind: 'none' } })).newVisitor).toEqual({
      state: 'none'
    })
    expect(inputs(null).newVisitor).toEqual({ state: 'unset' })
    // Above the cost limit, removed, or a code that is no longer approved.
    expect(inputs(plan({ maxCost: 2 })).newVisitor.state).toBe('gone')
    expect(inputs(plan({ maxCost: null })).newVisitor.state).toBe('gone')
    expect(newVisitorFrom([ten], [], plan()).state).toBe('gone')
  })

  it('goes into every popup, over the best code', () => {
    const now = inputs(plan())
    expect(popupOffer(none, now, needs)).toEqual(shopperOffer(gift))
    expect(popupOffer(codeOffer(twenty), now, needs)).toEqual(
      shopperOffer(gift)
    )
    // A sign-up popup that gives nothing stays that way.
    expect(popupOffer(none, now, { needs: false })).toBe(none)
    // Unchanged content stays the same object (nothing to save).
    const same = shopperOffer(gift)
    expect(popupOffer(same, now, needs)).toBe(same)
  })

  it('leaves what the owner picked for this popup, and what is live', () => {
    const now = inputs(plan())
    const own = { ...codeOffer(twenty), picked: true as const }
    expect(popupOffer(own, now, needs)).toBe(own)
    const live = codeOffer(twenty)
    expect(popupOffer(live, now, { ...needs, live: true })).toBe(live)
    // An offer that ended is replaced even then.
    const ended = { ...codeOffer(twenty), codeId: id(9), picked: true as const }
    expect(popupOffer(ended, now, { ...needs, live: true })).toEqual(
      shopperOffer(gift)
    )
  })

  it('never swaps in another offer when the choice ended or was "No offer"', () => {
    const gone = inputs(plan({ maxCost: 1 }))
    expect(popupOffer(codeOffer(ten), gone, needs)).toEqual(none)
    expect(lostNewVisitorOffer(none, gone)).toBe(true)
    expect(lostNewVisitorOffer({ mode: 'none', picked: true }, gone)).toBe(
      false
    )
    const zero = inputs(plan({ newVisitor: { kind: 'none' } }))
    expect(popupOffer(codeOffer(ten), zero, { needs: false })).toEqual(none)
  })

  it('works as before for a store that has not chosen yet', () => {
    const unset = inputs(null)
    const kept = codeOffer(ten)
    expect(popupOffer(kept, unset, needs)).toBe(kept)
    expect(popupOffer(none, unset, needs)).toEqual(codeOffer(twenty))
  })
})

describe('an offer that is not a percent, in a popup', () => {
  const template = compileTemplate({
    html: '<h2>Hello</h2><p>Join us</p>',
    css: ''
  }).compiled!
  const made = (offer: ShopperOffer) =>
    parseContent(
      generateContent(template, {
        ...sampleBrand,
        newVisitor: { state: 'offer', offer: shopperOffer(offer) }
      }).content
    ).content

  it('starts every new popup with it, in its own words', () => {
    const content = made(gift)
    expect(content.offer).toEqual(shopperOffer(gift))
    expect(offerLabel(content.offer)).toBe('Free lip balm')
    expect(offerSlotValues(content.offer)).toEqual({
      offerValue: 'Free',
      offerSuffix: 'lip balm'
    })
    expect(sendsCodeByEmail(content)).toBe(true)
    expect(popupPresentationCopy(content).signupBody).toBe(
      'Enter your email and we’ll send your free lip balm code.'.replace(
        '’',
        "'"
      )
    )
    expect(publishPayload(template, content, 'Store').reward).toEqual({
      offerId: gift.id,
      code: 'BALM',
      percent: null,
      label: 'Free lip balm'
    })
  })

  it('never speaks of a code when there is none to enter', () => {
    const content = { ...made(early), success: { showCode: true } }
    expect(sendsCodeByEmail(content)).toBe(false)
    const words = Object.values(popupPresentationCopy(content)).join(' ')
    expect(words).toContain('You’re on the list for early access.')
    expect(words).not.toMatch(/your code/i)
    expect(
      buildPopup(template, content, { brandName: 'Store', mode: 'live' }).markup
    ).not.toContain('Your code')
  })

  it('goes live only while the store may give it', () => {
    const content = made(gift)
    const offer = (ids: Set<string>) =>
      publishBlockers(template, content, ids).filter((b) => b.field === 'offer')
    expect(offer(approvedOfferIds({ codes: [], offers: [gift] }))).toEqual([])
    expect(offer(approvedOfferIds({ codes: [ten] }))).toHaveLength(1)
  })
})

describe('what other shoppers get (POP-OFFER-202)', () => {
  const template = compileTemplate({
    html: '<h2>Hello</h2><p>Join us</p>',
    css: ''
  }).compiled!
  const withPlan = (over: Partial<OfferPlan> = {}) => {
    const p = plan({
      groups: [
        { group: 'leaving', kind: 'code', id: twenty.id, over: null },
        { group: 'big_cart', kind: 'offer', id: early.id, over: 80 }
      ],
      ...over
    })
    return { ...inputs(p), groups: planGroups([ten, twenty], [gift, early], p) }
  }
  const content = (over: object = {}) =>
    parseContent({
      ...generateContent(template, { ...sampleBrand, ...withPlan() }).content,
      ...over
    }).content

  it('goes into every new popup beside the new visitor’s offer', () => {
    expect(content().groups).toEqual([
      { group: 'big_cart', offer: shopperOffer(early), over: 80 },
      { group: 'leaving', offer: codeOffer(twenty), over: null }
    ])
  })

  it('leaves out a group with the same offer, or one that ended', () => {
    const p = plan({
      maxCost: null,
      newVisitor: { kind: 'code', id: ten.id },
      groups: [
        { group: 'leaving', kind: 'code', id: ten.id, over: null },
        // Above the cost limit now.
        { group: 'bought', kind: 'offer', id: gift.id, over: null }
      ]
    })
    const now = { ...inputs(p), groups: planGroups([ten], [gift], p) }
    expect(withOffers(content(), now, needs).groups).toBeUndefined()
  })

  it('an offer he picked for one popup is for everyone in it', () => {
    const own = changeOffer(
      content(),
      { ...codeOffer(ten), picked: true },
      withPlan()
    )
    expect(own.groups).toBeUndefined()
    expect(withOffers(own, withPlan(), needs)).toBe(own)
    // Back to the new visitor's: the others come back too.
    expect(
      changeOffer(own, shopperOffer(gift), withPlan()).groups
    ).toHaveLength(2)
  })

  it('stays as shoppers see it while live, until an offer ends', () => {
    const now = { ...withPlan(), groups: [] }
    const live = content()
    expect(withOffers(live, now, { ...needs, live: true })).toBe(live)
    const ended = { ...now, codes: [ten] }
    expect(
      withOffers(live, ended, { ...needs, live: true }).groups
    ).toBeUndefined()
  })

  it('shows and publishes each group’s own offer, and no other’s words', () => {
    const base = content()
    const popup = {
      ...base,
      values: { ...base.values, heading: 'Get free lip balm today' }
    }
    const { groups, reward } = publishPayload(template, popup, 'Store')
    expect(reward).toMatchObject({ code: 'BALM' })
    expect(groups!.leaving).toMatchObject({
      reward: { code: 'WELCOME20', percent: 20 }
    })
    expect(groups!.leaving!.markup).toContain('Get 20% off today')
    expect(groups!.leaving!.markup).not.toMatch(/lip balm/i)
    expect(groups!.big_cart).toMatchObject({ over: 80 })
    // The code itself is never in what a visitor's browser gets.
    expect(groups!.leaving!.markup).not.toContain('WELCOME20')
  })

  it('goes live only while every group’s offer may be given', () => {
    const stops = (codes: OfferCode[]) =>
      publishBlockers(
        template,
        content(),
        approvedOfferIds({ codes, offers: [gift, early] })
      ).filter((b) => b.field === 'offer')
    expect(stops([twenty])).toEqual([])
    expect(stops([ten])).toHaveLength(1)
  })

  it('never promises an email for a group while none goes out', () => {
    // A new visitor gets early access (no code), a leaving one a code.
    const popup = { ...content(), offer: shopperOffer(early) }
    const shown = withDelivery(popup, false)
    expect(shown.success).toEqual({ showCode: true })
    expect(
      publishPayload(template, shown, 'Store').groups!.leaving!.success
    ).toEqual({ showCode: true })
  })
})
