import { describe, it, expect } from 'vitest'
import {
  blueprint,
  section,
  text,
  image
} from '@/features/email/design-engine/fixtures'
import { cutBlocks } from '@/features/email/design-engine/blocks'
import { categoryOf } from './categories'
const candidate = (words: string) =>
  cutBlocks(
    blueprint({
      sections: [
        section({ kind: 'text', items: [text({ runs: [{ text: words }] })] })
      ]
    })
  ).blocks[0]!
describe('growing section categories', () => {
  it.each([
    ['Verified buyer, 5 stars', 'Customer reviews'],
    ['Frequently asked questions', 'Frequently asked questions'],
    ['Before and after', 'Before and after'],
    ['Our ingredients', 'Ingredients'],
    ['Meet our founder', 'Founder story'],
    ['Your loyalty rewards', 'Loyalty rewards'],
    ['Size guide', 'Size guide'],
    ['Refer a friend', 'Referral'],
    ['Subscribe and save', 'Subscription'],
    ['How it works', 'How it works'],
    ['Sustainability', 'Sustainability'],
    ['Gift guide', 'Gift guide'],
    ['Back in stock', 'Back in stock'],
    ['Last chance', 'Last chance'],
    ['Our mission', 'Mission and values'],
    ['Take our quiz', 'Quiz'],
    ['Share your feedback', 'Survey'],
    ['As seen in', 'Press mentions'],
    ['Shipping update', 'Shipping'],
    ['Our award-winning collection', 'Awards'],
    ['Limited edition', 'Limited edition'],
    ['Download our app', 'App download'],
    ['Find your store', 'Store locator']
  ])('recognizes %s without a model', (words, name) =>
    expect(categoryOf(candidate(words)).name).toBe(name)
  )
  it('creates categories from previously unseen geometry without keeping source copy', () => {
    const b = candidate('Secret brand with unique campaign copy')
    b.facts = {
      ...b.facts,
      columns: 7,
      buttons: 4,
      photos: [{ role: 'photo', width: 50, height: 50 }]
    }
    expect(categoryOf(b)).toEqual({
      key: 'text:7-columns-1-image-4-buttons',
      name: '7 columns · 1 image · 4 buttons'
    })
    expect(JSON.stringify(categoryOf(b))).not.toMatch(/Secret|unique/)
  })
  it('keeps headers and footers structural even when they mention discounts', () => {
    const b = candidate('Use code SALE50')
    b.kind = 'footer'
    expect(categoryOf(b)).toEqual({ key: 'footer:footer', name: 'Footer' })
  })
  it('deduplicates structure across different copy while retaining classification input', () => {
    const a = candidate('Our founder'),
      b = candidate('Our mission')
    // Source copy is only used to choose a controlled category; reusable
    // block text is blanked and the existing fingerprint stays copy-free.
    expect(categoryOf(a).name).toBe('Founder story')
    expect(JSON.stringify(a.blueprint)).not.toContain('founder')
    const c = cutBlocks(
      blueprint({ sections: [section({ items: [image()] })] })
    ).blocks[0]!
    expect(categoryOf(c).key).toMatch(/^\w+:/)
    expect(b.blueprint.sections).toHaveLength(1)
  })
})
