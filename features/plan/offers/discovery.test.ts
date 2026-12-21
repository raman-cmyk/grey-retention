// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { discoverOffers } from './discovery'
import { findingInput } from '@/features/brand/onboarding/findings'

describe('store offer discovery', () => {
  it('never guesses USD from a dollar sign and keeps currency-specific deals distinct', () => {
    expect(discoverOffers('$10 off')[0]!.value).toEqual({ kind: 'amount' })
    expect(discoverOffers('$10 off', 'CAD')[0]!.value).toEqual({
      kind: 'amount_off',
      amount: 10,
      currency: 'CAD'
    })
    expect(discoverOffers('US$10 off')[0]!.value).toEqual({
      kind: 'amount_off',
      amount: 10,
      currency: 'USD'
    })
    expect(discoverOffers('$10 off', 'CAD')[0]!.key).not.toBe(
      discoverOffers('$10 off', 'USD')[0]!.key
    )
  })
  it('keeps several incentives with their thresholds, codes and restrictions', () => {
    const offers = discoverOffers(
      [
        'Free shipping on orders over $75 in the US.',
        'Free gift with purchase over $120.',
        'Buy one, get one free.',
        '3 for $40',
        'Bundle and save',
        'Subscribe and save 15% off every delivery.',
        'Sign up for 10% off your first order.',
        'Earn double rewards points this weekend.',
        'Refer a friend and get a reward.',
        'Clearance sale',
        '$15 off orders over $100.',
        'Use code EXTRA15',
        'Excludes gift cards.'
      ].join('\n')
    )
    expect(new Set(offers.map((o) => o.kind))).toEqual(
      new Set([
        'shipping',
        'gift',
        'bogo',
        'multibuy',
        'bundle',
        'subscription',
        'signup',
        'loyalty',
        'referral',
        'sale',
        'amount'
      ])
    )
    expect(offers.find((o) => o.kind === 'amount')).toMatchObject({
      code: 'EXTRA15',
      terms: '$15 off orders over $100. Use code EXTRA15 Excludes gift cards.',
      value: { kind: 'amount' }
    })
    for (const o of offers)
      expect(
        findingInput.safeParse({
          topic: 'promotion',
          statement: o.terms,
          value: o.value,
          evidence: { ref: 'klaviyo:campaign:Test1' },
          confidence: 1
        }).success,
        o.terms
      ).toBe(true)
  })

  it('separates shipping regions, thresholds, gift products and discount restrictions', () => {
    const offers = discoverOffers(
      'Free shipping over $50 in the US.\nFree shipping over $100 in Canada.\nFree tote with every order.\nFree mug with every order.\n20% off. Excludes bundles.\n20% off. Excludes clearance.'
    )
    expect(offers.filter((o) => o.kind === 'shipping')).toHaveLength(2)
    expect(offers.filter((o) => o.kind === 'gift')).toHaveLength(2)
    expect(offers.filter((o) => o.kind === 'percent')).toHaveLength(2)
  })

  it('joins split terms once and never borrows a code from another promotion', () => {
    const offers = discoverOffers(
      'Save 20%\nUse code SAVE20\nFree shipping\nOn orders over $80\n10% off with code TENOFF'
    )
    expect(offers).toHaveLength(3)
    expect(offers.map((o) => [o.label, o.code])).toEqual([
      ['20% off', 'SAVE20'],
      ['Free shipping', null],
      ['10% off', 'TENOFF']
    ])
    expect(offers[1]!.terms).toBe('Free shipping On orders over $80')
  })

  it('rejects prices, composition percentages, negation, template tags and personal data', () => {
    expect(
      discoverOffers(
        'Only $35\n100% cotton\nNo free shipping available\nThis offer has expired\nWelcome {{ first_name }}: save 15%\nEmail maya@example.com for 20% off'
      )
    ).toEqual([])
    expect(discoverOffers('Free shipping ' + 'conditions '.repeat(40))).toEqual(
      []
    )
  })

  it('requires a deal mechanic for set and bundle copy', () => {
    expect(
      discoverOffers('Save on sets\nSave room with a travel kit\nShop bundles')
    ).toEqual([])
    expect(discoverOffers('Take 15% off skincare sets')).toMatchObject([
      { kind: 'percent', value: { percent: 15 } }
    ])
  })
})
