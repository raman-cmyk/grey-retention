import { describe, expect, it } from 'vitest'
import {
  neverDiscountWords,
  offerWithinLimit,
  parseMoney,
  parseOfferLabel
} from './plan'
import { offerSuggestions } from './suggestions'
import { moneyWords } from './words'

describe('shopper offers (POP-OFFER-202)', () => {
  it('stays inside the cost limit; what costs nothing always fits', () => {
    expect(offerWithinLimit({ cost: 8 }, 8)).toBe(true)
    expect(offerWithinLimit({ cost: 8.01 }, 8)).toBe(false)
    expect(offerWithinLimit({ cost: 1 }, null)).toBe(false)
    expect(offerWithinLimit({ cost: 0 }, null)).toBe(true)
  })

  it('reads money as typed, and refuses what is not money', () => {
    expect(parseMoney('8')).toBe(8)
    expect(parseMoney(' $7.80 ')).toBe(7.8)
    expect(parseMoney('')).toBeNull()
    for (const bad of ['-1', 'abc', '8.123', '1,000', '$'])
      expect(parseMoney(bad), bad).toBeUndefined()
  })

  it('takes short plain words, never a percent or markup', () => {
    expect(parseOfferLabel('  Free   lip balm ')).toBe('Free lip balm')
    for (const bad of [
      '',
      'x',
      '50% off',
      '<b>Gift</b>',
      '{{ x }}',
      'a'.repeat(25)
    ])
      expect(parseOfferLabel(bad), bad).toBeNull()
  })

  it('says what is never discounted', () => {
    expect(neverDiscountWords([])).toBeNull()
    expect(neverDiscountWords(['gift_cards'])).toBe('Not valid on gift cards.')
    expect(neverDiscountWords(['sale_items', 'gift_cards'])).toBe(
      'Not valid on gift cards or items already on sale.'
    )
  })

  it('suggests what the store already promises, never what it added', () => {
    const texts = [
      'Free shipping on orders over $50',
      'Get 15% off your first order with code WELCOME15',
      'Up to 40% off sitewide'
    ]
    const found = offerSuggestions(texts, { labels: [], codes: [] })
    expect(found.map((s) => s.type)).toEqual(['shipping', 'percent'])
    expect(found[0]!.label).toBe('Free shipping over $50')
    expect(found[1]).toMatchObject({ percent: 15, code: 'WELCOME15' })
    expect(
      offerSuggestions(texts, { labels: ['15% off'], codes: [] }).map(
        (s) => s.type
      )
    ).toEqual(['shipping'])
  })

  it('writes money in the store’s currency, or plain when it is not known', () => {
    expect(moneyWords(8, 'USD')).toBe('$8')
    expect(moneyWords(7.8, 'USD')).toBe('$7.80')
    expect(moneyWords(8, null)).toBe('8')
  })
})
