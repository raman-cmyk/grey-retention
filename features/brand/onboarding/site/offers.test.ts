// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { readPage } from './pages'
import { siteOfferFindings } from './offers'

describe('site incentives', () => {
  it('captures late-page and accessible banner offers without changing the model context limit', () => {
    const page = readPage(
      '<div>' +
        'Product story '.repeat(1100) +
        '</div><footer>Free shipping over $75 in the US.</footer><img src="/sale.jpg" alt="Free gift with purchase over $100"><p hidden>90% off</p><script>20% off</script>',
      'https://store.example/',
      'home'
    )
    expect(page.text.length).toBe(12000)
    const offers = siteOfferFindings(page)
    expect(offers).toHaveLength(2)
    expect(offers.map((o) => o.statement)).toEqual([
      'Free shipping over $75 in the US.',
      'Free gift with purchase over $100'
    ])
    expect(
      offers.every((o) => 'url' in o.evidence && o.evidence.url === page.url)
    ).toBe(true)
  })
})
