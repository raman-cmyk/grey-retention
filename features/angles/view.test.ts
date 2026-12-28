import { describe, expect, it } from 'vitest'
import { emailProofs, rankedAngles, type AngleRow } from './view'

const row = (id: string, over: Partial<AngleRow> = {}): AngleRow => ({
  id,
  words: `Reason to buy ${id}`,
  kind: 'other',
  niche: null,
  state: 'suggested',
  revision: 1,
  ad_source: null,
  ad_count: null,
  ad_spend: null,
  ad_purchases: null,
  ad_purchase_value: null,
  ad_roas: null,
  ad_currency: null,
  ...over
})
const manager = (over: Partial<AngleRow> = {}) =>
  row('a', {
    ad_source: 'ads_manager',
    ad_count: 14,
    ad_spend: 8420,
    ad_purchases: 310,
    ad_purchase_value: 24418,
    ad_roas: 2.9,
    ad_currency: 'USD',
    ...over
  })
const proof = (r: AngleRow, tags: Parameters<typeof rankedAngles>[1] = []) =>
  rankedAngles([r], tags, 'USD')[0]!
const email = (value: number | null, offer: string | null = null) => ({
  angle_id: 'a',
  angle_offer: offer,
  results: value === null ? null : { conversion_value: value }
})

describe('one line of proof, from stored numbers only (ANGLE-001)', () => {
  it('shows ads with sales', () => {
    expect(proof(manager())).toMatchObject({
      proof: '14 ads · $8,420 spent · 310 purchases · 2.9 ROAS',
      bySales: true
    })
  })
  it('says when ads are not proven by sales', () => {
    expect(
      proof(
        manager({ ad_purchases: null, ad_purchase_value: null, ad_roas: null })
      )
    ).toMatchObject({
      proof: '14 ads · $8,420 spent. Not proven by sales.',
      bySales: false
    })
    expect(
      proof(row('a', { ad_source: 'ads_library', ad_count: 1 }))
    ).toMatchObject({
      proof: 'Seen in 1 ad. Not proven by sales.',
      bySales: false
    })
  })
  it('adds up past emails and says how many had an offer', () => {
    expect(proof(row('a'), [email(1000), email(240, '10% off')])).toMatchObject(
      {
        proof: '2 past emails · $1,240 in sales · 1 had an offer',
        bySales: true,
        weight: 1000
      }
    )
    // Sales that came with a discount do not prove the angle.
    expect(proof(row('a'), [email(900, '10% off')])).toMatchObject({
      proof: '1 past email · $900 in sales · it had an offer',
      bySales: false
    })
    expect(proof(row('a'), [email(null)]).proof).toBe(
      'Used in 1 past email. No sales numbers yet.'
    )
    // Sales are never said of emails without results.
    expect(
      proof(row('a'), [
        ...Array.from({ length: 6 }, () => email(100)),
        ...Array.from({ length: 6 }, () => email(null, '10% off'))
      ]).proof
    ).toBe('6 of 12 past emails with results · $600 in sales')
  })
  it('ignores a result that is not a number', () => {
    expect(
      emailProofs([
        {
          angle_id: 'a',
          angle_offer: null,
          results: { conversion_value: NaN }
        },
        { angle_id: null, angle_offer: null, results: { conversion_value: 5 } }
      ]).get('a')
    ).toEqual({
      emails: 1,
      withResults: 0,
      sales: null,
      withOffer: 0,
      salesWithoutOffer: 0
    })
  })
  it('puts approved first, then the best proven, and never a refused one', () => {
    const order = rankedAngles(
      [
        row('library', { ad_source: 'ads_library', ad_count: 9 }),
        manager({ id: 'sold' }),
        row('no', { state: 'rejected' }),
        // Found once, but no email or ad uses it any more.
        row('unused'),
        row('yes', { state: 'approved' })
      ],
      [],
      'USD'
    ).map((a) => a.id)
    expect(order).toEqual(['yes', 'sold', 'library'])
  })
})
