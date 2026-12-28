import { describe, expect, it } from 'vitest'
import { isNonProduct } from './non-product'

const addOns = [
  'Package Protection',
  'Shipping Protection',
  'SHIPPING PROTECTION™',
  'Shipping Protection - Medium',
  'Shipping & Package Protection',
  'Route Shipping Insurance',
  'Route Package Protection by Route',
  'Order protection',
  'Order Protection+',
  'Order Protection Plan',
  'Delivery Guarantee',
  'Returns Protection',
  'Gift Card',
  'Gift Cards',
  'Giftcard',
  'E-gift card',
  'eGift Card',
  'Acme Store Gift Card - $50',
  'Gift Card ($25)',
  'Gift card for a friend',
  '$100 Gift Card',
  'Digital gift voucher',
  'Gift Certificate',
  'Geschenkgutschein',
  'Carte cadeau',
  'Tip',
  'Tips',
  'Tip - $5',
  'Tip (10%)',
  'Tip for our team',
  'Tips for our packing team',
  'Leave a tip',
  'Free Returns Coverage',
  'Donation',
  '$5 Donation',
  'Donation to the animal shelter',
  'Donate $1',
  'Carbon neutral shipping',
  'Carbon Offset',
  'Extended warranty',
  '2 Year Extended Warranty',
  'Lifetime Warranty',
  '3-Year Protection Plan',
  'Shipping fee',
  'Shipping & Handling',
  'Express Shipping',
  'Rush processing',
  'Restocking Fee',
  'Store credit',
  'Gift wrapping'
]

const products = [
  'Gift set',
  'Gift box',
  'Holiday Gift Box for Her',
  'Sun Protection Cream SPF 50',
  'Heat protection spray',
  'UV Protection Shirt',
  'Color Protection Shampoo',
  'Skin Protection Plan Kit',
  'Tip-toe socks',
  'Felt Tip Pen',
  'Tips & Toes Nail Kit',
  'Tip to Toe Balm',
  'Tips for Better Sleep',
  'Silicone Ear Tips',
  'Travel insurance wallet',
  'Gift Card Holder',
  'Gift Card Wallet',
  'Gift Cards (Pack of 10)',
  'Thank You Gift Card Set',
  'Candle with Gift Card',
  'Candle & Gift Card',
  'Greeting Card',
  'Playing Cards',
  'Package Protection Mailer Bags',
  'Shipping Labels',
  'Shipping Protection Box',
  'Steel Pan with Lifetime Warranty',
  'Steel Pan - 10 Year Warranty',
  'Backpack with extended warranty',
  'Donation T-Shirt',
  'Blood Donation Mug',
  'Carbon Neutral Sneaker',
  'Carbon Fiber Wallet',
  'Delivery Bag',
  'Express Dry Towel',
  'Wrapping Paper',
  'Screen Protector',
  'Order in Chaos Print',
  'Protection Candle',
  ''
]

describe('isNonProduct (ONB-202)', () => {
  it.each(addOns)('takes "%s" for an add-on', (title) => {
    expect(isNonProduct({ title })).toBe(true)
  })

  it.each(products)('keeps "%s" as a product', (title) => {
    expect(isNonProduct({ title })).toBe(false)
  })

  it('reads the product type when it is known', () => {
    expect(isNonProduct({ title: 'Send a surprise', type: 'Gift Cards' })).toBe(
      true
    )
    expect(isNonProduct({ title: 'Field Overshirt', type: 'Shirts' })).toBe(
      false
    )
    expect(isNonProduct({ title: 'Field Overshirt', type: null })).toBe(false)
  })
})
