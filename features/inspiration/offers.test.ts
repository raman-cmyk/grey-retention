import { describe, expect, it } from 'vitest'
import { emailOffers, offerImageDescriptions, offerInventory } from './offers'

describe('Observed offers', () => {
  it('keeps an unknown discount value unknown instead of calling it a different offer', () => {
    expect(
      emailOffers({
        subject: 'A special offer',
        stored: { kind: 'percent', value: null, code: null }
      })[0]
    ).toMatchObject({ kind: 'percent', label: 'Percentage discount' })
    expect(
      emailOffers({
        subject: 'A special offer',
        stored: { kind: 'amount', value: null, code: null }
      })[0]
    ).toMatchObject({ kind: 'amount', label: 'Money off' })
  })
  it('does not confuse percentage savings with free-item counts', () => {
    const offers = emailOffers({
      subject: 'Buy 3 get 30% off. 100% off your sample.'
    })
    expect(offers.map((offer) => offer.label)).toEqual(['30% off', '100% off'])
    expect(offers.some((offer) => offer.kind === 'bogo')).toBe(false)
  })
  it('lists simultaneous discounts, gifts, shipping and their real conditions', () => {
    const offers = emailOffers({
      subject: 'Save 25% off sitewide',
      text: 'Take 25% off sitewide with code SAVE25. Free shipping on orders over $50. A free gift with purchase.'
    })
    expect(offers.map((o) => o.label)).toEqual([
      '25% off',
      'Free shipping',
      'Free gift'
    ])
    expect(offers[0]).toMatchObject({ code: 'SAVE25', condition: 'sitewide' })
    expect(offers[1]).toMatchObject({
      code: null,
      condition: 'Orders over $50'
    })
    expect(offers[2]).toMatchObject({ code: null, condition: null })
  })
  it('keeps distinct depths, up-to offers, money off and multibuy pricing', () => {
    expect(
      emailOffers({
        subject: 'Save up to 40%',
        text: 'Extra 10% off. $15 off. 2 for $30. Lip favorites as low as $9.'
      }).map((o) => o.label)
    ).toEqual([
      'Up to 40% off',
      'Extra 10% off',
      '$15 off',
      '2 for $30',
      'From $9'
    ])
    expect(
      emailOffers({
        subject: 'Product price $50, tax 10%, 95% of customers love it'
      })
    ).toEqual([])
  })
  it('reads image descriptions, ignores hidden/tracking images and preserves classified offers', () => {
    const descriptions = offerImageDescriptions(
      '<img alt="30% off"><div style="display:none"><img alt="90% off"></div><img width="1" alt="80% off">'
    )
    expect(descriptions).toEqual(['30% off'])
    expect(
      emailOffers({
        subject: 'Our event',
        imageDescriptions: descriptions
      }).map((o) => o.label)
    ).toEqual(['30% off'])
    expect(
      emailOffers({
        subject: 'Our event',
        stored: { kind: 'percent', value: 20, code: 'EVENT20' }
      })[0]
    ).toMatchObject({ label: '20% off', code: 'EVENT20' })
  })
  it('counts each offer once per email, keeps all sources and uses the report window', () => {
    const now = Date.parse('2026-12-09T12:00:00Z')
    const row = (id: string, days: number, subject: string) => ({
      id,
      subject,
      receivedAt: new Date(now - days * 86400000).toISOString(),
      facts: null,
      offers: emailOffers({ subject })
    })
    const result = offerInventory(
      [
        row('a', 1, '25% off. 25% off.'),
        row('b', 2, '25% off'),
        row('c', 40, '50% off'),
        row('future', -1, '90% off')
      ],
      now
    )
    expect(result).toMatchObject({
      emails: 2,
      offerEmails: 2,
      windowDays: 30,
      offers: [{ label: '25% off', emails: 2 }]
    })
    expect(result.offers[0]?.sources.map((s) => s.id)).toEqual(['a', 'b'])
    expect(
      offerInventory([row('older', 45, 'Free shipping')], now)
    ).toMatchObject({ windowDays: 90, emails: 1 })
  })
})
