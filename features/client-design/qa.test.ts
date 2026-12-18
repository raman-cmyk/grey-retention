// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { checkClientDesign, type DesignQaContext } from './qa'
import type { DesignSubmission } from './contracts'

const product = {
  id: 'product',
  title: 'Everyday Balm',
  price: '$24.00',
  image: 'https://store.example/balm.jpg',
  url: 'https://store.example/balm',
  featurable: true
}
const img = 'https://gros.example/api/client-design/assets/asset'
const link =
  product.url + '?utm_source=gros&utm_medium=email&utm_campaign=gifts'
const fragment = `<div style="color:#222222;background-color:#ffffff"><h1>Everyday Balm</h1><img src="${img}" alt="Balm jar" width="100" height="100"><p>$24.00</p><p><a href="${link}">Shop balm</a></p></div>`
const footer =
  '<p>{{ organization.name }} {{ organization.full_address }}</p><p><a href="{% unsubscribe %}">Unsubscribe</a> <a href="{% manage_preferences %}">Preferences</a> <a href="{% web_view %}">View online</a></p>'
const make = (html = fragment): DesignSubmission => ({
  job_id: 'job',
  lease_token: 'lease',
  version: 1,
  subject: 'A gift for every day',
  preview_text: 'Explore our balm.',
  html: `<!doctype html><html lang="en"><head><title>Gift ideas</title></head><body>${html}${footer}</body></html>`,
  asset_ids: ['asset'],
  sections: [{ id: 'hero', kind: 'live_text', html, link: null, alt: null }],
  notes: ''
})
const context: DesignQaContext = {
  store: {
    brand: { site: 'https://store.example', name: 'Fixture Store' },
    facts: {
      freeShipping: null,
      deliveryDays: null,
      returnDays: null,
      guaranteeDays: null,
      approvedClaims: [],
      bannedPhrases: [],
      reviewsVerified: false
    }
  },
  products: [product],
  assets: [{ id: 'asset', url: img, role: 'catalog', product_id: product.id }],
  offer: null,
  sendAt: '2099-04-01T13:00:00Z'
}
describe('client Claude deterministic review', () => {
  it('accepts the exact catalog photo, price and tracked store link', () => {
    expect(checkClientDesign(make(), context)).toEqual({
      issues: [],
      links: [link]
    })
  })
  it('rejects changed prices, unsupported claims, unowned images and active HTML', () => {
    const candidate =
      fragment
        .replace('$24.00', '$17.00')
        .replace(img, 'https://other.example/photo.jpg')
        .replace('Shop balm', 'Shop balm, 9,000 happy customers') +
      '<script>alert(1)</script>'
    const checks = checkClientDesign(make(candidate), context).issues.map(
      (issue) => issue.check
    )
    expect(checks).toEqual(
      expect.arrayContaining([
        'prices',
        'claims',
        'products',
        'images',
        'markup'
      ])
    )
  })
  it('rejects untracked links and prices outside the submitted section inventory', () => {
    const takedown = make(fragment.replace(link, product.url))
    takedown.html = takedown.html.replace('</body>', '<p>$14.00</p></body>')
    expect(
      checkClientDesign(takedown, context).issues.map((item) => item.check)
    ).toEqual(expect.arrayContaining(['links', 'prices']))
  })
})
