import { describe, expect, it } from 'vitest'
import { isAddOn } from './photo-addon'

const product = (title: string, extra: Record<string, unknown> = {}) => ({
  title,
  url: null,
  price: 29,
  bestsellerRank: 5,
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

  it('reads the product’s address too, and free or tiny best-selling items', () => {
    expect(
      isAddOn(
        product('Protection', {
          url: 'https://shop.example.com/products/route-package-protection'
        })
      )
    ).toBe(true)
    expect(isAddOn(product('Mini sample', { price: 0 }))).toBe(true)
    // $2.98, sold with most orders: an add-on.
    expect(
      isAddOn(product('Peace of mind', { price: 2.98, bestsellerRank: 1 }))
    ).toBe(true)
  })

  it('never a real product with a similar word', () => {
    for (const title of [
      'Route 66 Leather Jacket',
      'Corso Weekender Bag',
      'Gift Set: Hand Cream Trio',
      'Express Delivery Hoodie',
      'Tipped Eyeliner Brush',
      'Sample Pack of 5 Teas'
    ])
      expect(isAddOn(product(title)), title).toBe(false)
    // Cheap but not a best seller (a real small item).
    expect(
      isAddOn(product('Lip balm', { price: 2.5, bestsellerRank: 40 }))
    ).toBe(false)
  })
})
