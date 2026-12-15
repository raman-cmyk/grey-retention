import { describe, expect, it } from 'vitest'
import { isAddOn } from './photo-addon'

const product = (title: string, extra: Record<string, unknown> = {}) => ({
  title,
  url: null,
  price: 29,
  ...extra
})

describe('add-ons are never a popup’s picture (POP-IMG-102)', () => {
  it('knows shipping protection, insurance and the apps that sell it', () => {
    for (const title of [
      'Route Package Protection',
      'Route Shipping Protection',
      'Navidium Shipping Protection',
      'ShipInsure',
      'Corso Package Protection',
      'Seel Worry-Free Purchase',
      'Package Protection',
      'Shipping protection',
      'Order Protection',
      'Shipping Insurance',
      'Green Shipping (carbon neutral)'
    ])
      expect(isAddOn(product(title)), title).toBe(true)
  })

  it('knows gift cards, tips, donations, processing, warranties, gift wrap and free gifts', () => {
    for (const title of [
      'Gift Card',
      'E-Gift Card',
      'Digital gift card',
      'Add a tip for our team',
      'Donation to our charity partner',
      'Priority Processing',
      'Rush processing',
      'Extended Warranty',
      '2-Year Protection Plan',
      'Gift wrapping',
      'Free Gift'
    ])
      expect(isAddOn(product(title)), title).toBe(true)
  })

  it('reads the product’s address too, and free or tiny items that ride along with most orders', () => {
    expect(
      isAddOn(
        product('Protection', {
          url: 'https://shop.example.com/products/route-package-protection'
        })
      )
    ).toBe(true)
    expect(isAddOn(product('Mini sample', { price: 0 }))).toBe(true)
    // 2.98 in a store whose median price is 40 (7%), sold half as often as
    // everything else together: an add-on.
    expect(
      isAddOn(
        product('Peace of mind', {
          price: 2.98,
          priceVsMedian: 0.07,
          unitsVsOthers: 0.5
        })
      )
    ).toBe(true)
  })

  it('still flags the plain add-on names', () => {
    for (const title of [
      'Shipping Protection',
      'Gift Card',
      'Express Processing',
      'Free Gift Tote'
    ])
      expect(isAddOn(product(title)), title).toBe(true)
  })

  it('never a real product with a similar word', () => {
    for (const title of [
      'Route 66 Leather Jacket',
      'Route 66 Sun Protection Lotion',
      'Mulberry Silk Hair Protection Bonnet',
      'Corso Weekender Bag',
      'Charity Bracelet',
      'Hair Care Plan Bundle',
      'Lifetime Warranty Backpack',
      'Gift Set: Hand Cream Trio',
      'Express Delivery Hoodie',
      'Tipped Eyeliner Brush',
      'Sample Pack of 5 Teas',
      'Mineral Deposit Cleaner'
    ])
      expect(isAddOn(product(title)), title).toBe(false)
  })

  it('keeps cheap real best sellers (a lip balm, hair ties)', () => {
    // 4 in a store whose median is 30 (13%), the best seller.
    expect(
      isAddOn(
        product('Lip balm', {
          price: 4,
          priceVsMedian: 0.13,
          unitsVsOthers: 0.6
        })
      )
    ).toBe(false)
    // 2.5 (8%) but sold like any best seller, not with most orders.
    expect(
      isAddOn(
        product('Hair ties (3 pack)', {
          price: 2.5,
          priceVsMedian: 0.08,
          unitsVsOthers: 0.2
        })
      )
    ).toBe(false)
    // Too few products to tell what the store's usual price is.
    expect(
      isAddOn(
        product('Hair ties', {
          price: 2.5,
          priceVsMedian: null,
          unitsVsOthers: 0.9
        })
      )
    ).toBe(false)
  })
})
