import { describe, expect, it } from 'vitest'
import {
  defaultAudience,
  defaultProducts,
  setupProducts
} from './setup-defaults'
describe('reference setup defaults', () => {
  it('prefers the real 90-day segment over 180 days without guessing identifiers', () => {
    expect(
      defaultAudience([
        { id: 'older', label: 'Engaged 180 days' },
        { id: 'actual', label: 'Engaged (90 days)' }
      ])
    ).toBe('actual')
    expect(defaultAudience([{ id: 'all', label: 'All subscribers' }])).toBe('')
  })
  it('prefers products with recorded sales when suggesting reference picks', () => {
    expect(
      defaultProducts(
        [
          { id: 'words-match', title: 'Winter serum' },
          { id: 'third', title: 'Cleanser', unitsSold90d: 3 },
          { id: 'first', title: 'Balm', unitsSold90d: 39 },
          { id: 'second', title: 'Soap', unitsSold90d: 23 }
        ],
        'Winter serum'
      )
    ).toEqual(['first', 'second', 'third'])
  })
  it('deduplicates catalog titles and excludes protection from default picks', () => {
    const products = [
      { id: 'fee', title: 'Package Protection' },
      { id: 'a', title: 'Face balm' },
      { id: 'duplicate', title: ' FACE balm ' },
      { id: 'b', title: 'Winter serum' },
      { id: 'c', title: 'Soap' },
      { id: 'd', title: 'Lip balm' }
    ]
    expect(setupProducts(products).map((p) => p.id)).toEqual([
      'a',
      'b',
      'c',
      'd'
    ])
    expect(defaultProducts(products, 'Our winter favorites')).toEqual([
      'b',
      'a',
      'c'
    ])
  })
})
