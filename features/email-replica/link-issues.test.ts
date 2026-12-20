// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { replicaLinkIssues } from './link-issues'

const catalog = {
  brand: {
    name: 'Sample Studio',
    site: 'https://sample.example',
    logo: 'https://sample.example/logo.png'
  },
  products: [
    {
      id: 'balm',
      title: 'Everyday Tallow Balm',
      image: 'https://sample.example/balm.png',
      url: 'https://sample.example/products/balm',
      price: '$20',
      featurable: true
    },
    {
      id: 'serum',
      title: 'Firming Peptide Serum',
      image: 'https://sample.example/serum.png',
      url: 'https://sample.example/products/serum',
      price: '$30',
      featurable: true
    },
    {
      id: 'lip',
      title: 'Tallow Lip Balm',
      image: 'https://sample.example/lip.png',
      url: 'https://sample.example/products/lip',
      price: '$10',
      featurable: true
    }
  ]
}
const check = (html: string) => replicaLinkIssues(html, catalog)

describe('catalog destination fidelity', () => {
  it('preserves approved Claude links and validates a rewritten product button', () => {
    const balm = catalog.products[0]!.url
    const tracked = `${balm}?utm_source=email&utm_medium=campaign`
    const footer =
      '<a href="{% unsubscribe %}">Unsubscribe</a><a href="https://social.example/studio">Instagram</a>'
    const original = `<a href="${tracked}">Shop now</a>${footer}`
    expect(
      replicaLinkIssues(
        `<a href="${tracked}">Shop Everyday Tallow Balm</a>${footer}`,
        catalog,
        original
      )
    ).toEqual([])
    expect(
      replicaLinkIssues(
        `<a href="${tracked}">Shop Firming Peptide Serum</a>${footer}`,
        catalog,
        original
      ).join(' ')
    ).toContain('matching catalog product page')
    expect(
      replicaLinkIssues(
        `${original}<a href="https://other.example/">Find out more</a>`,
        catalog,
        original
      ).join(' ')
    ).toContain('exact supplied brand or featurable product URL')
  })
  it('accepts real product links, site navigation and a homepage logo', () => {
    expect(
      check(`<a href="${catalog.brand.site}"><img src="${catalog.brand.logo}" alt="Sample Studio"></a>
        <a href="${catalog.brand.site}">Shop all</a>
        <a href="${catalog.products[0]!.url}"><img src="${catalog.products[0]!.image}" alt="Balm"></a>
        <a href="${catalog.products[0]!.url}">Shop Everyday Tallow Balm</a>`)
    ).toEqual([])
  })
  it.each([catalog.brand.site, catalog.products[1]!.url])(
    'rejects a named product button pointing at %s',
    (destination) => {
      expect(
        check(`<a href="${destination}">Shop Everyday Tallow Balm</a>`).join(
          ' '
        )
      ).toContain('matching catalog product page')
    }
  )
  it('resolves a distinctive short product CTA without guessing ambiguous words', () => {
    expect(
      check(`<a href="${catalog.brand.site}">SHOP SERUM</a>`).join(' ')
    ).toContain('Firming Peptide Serum')
    expect(
      check(`<a href="${catalog.brand.site}">Our everyday essentials</a>`)
    ).toEqual([])
    expect(check(`<a href="${catalog.brand.site}">Shop balm</a>`)).toEqual([])
  })
  it('matches decoded text across nested elements and punctuation', () => {
    expect(
      check(
        `<a href="${catalog.brand.site}">Shop <strong>Firming Peptide</strong> Ser&#117;m!</a>`
      ).join(' ')
    ).toContain('Firming Peptide Serum')
  })
  it('requires product images to be individually linked to the product shown', () => {
    const photo = `<img src="${catalog.products[0]!.image}" alt="Balm">`
    for (const html of [
      photo,
      `<a href="${catalog.brand.site}">${photo}</a>`,
      `<a href="${catalog.products[1]!.url}">${photo}</a>`
    ])
      expect(check(html)).toContain(
        'Every catalog product image must link directly to its matching product page.'
      )
  })
  it('does not accept visible button text without a working destination', () => {
    for (const href of ['', '#', 'javascript:alert(1)'])
      expect(check(`<a href="${href}">Shop serum</a>`).length).toBeGreaterThan(
        0
      )
    expect(check('<a>Shop serum</a>').length).toBeGreaterThan(0)
  })
  it('rejects invented collection and social destinations even on the brand domain', () => {
    expect(
      check('<a href="https://sample.example/collections/new">New arrivals</a>')
    ).toContain(
      'Every link must use an exact supplied brand or featurable product URL; do not invent collection or social destinations.'
    )
    expect(
      check('<a href="https://instagram.com/sample">Instagram</a>').length
    ).toBeGreaterThan(0)
    expect(check(`<a href="${catalog.brand.site}">IG</a>`)).toContain(
      'Remove social links when their real saved destinations are unavailable; a social icon must not lead to the store homepage.'
    )
  })
  it('does not use an unavailable catalog item to authorize a destination', () => {
    expect(
      replicaLinkIssues(
        `<a href="${catalog.products[1]!.url}">Shop serum</a>`,
        {
          ...catalog,
          products: catalog.products.map((p) => ({
            ...p,
            featurable: p.id !== 'serum'
          }))
        }
      ).length
    ).toBeGreaterThan(0)
  })
  it('allows shared variant photos only when the destination belongs to that photo', () => {
    expect(
      replicaLinkIssues(
        `<a href="${catalog.products[1]!.url}"><img src="${catalog.products[0]!.image}"></a>`,
        {
          ...catalog,
          products: catalog.products.map((p) => ({
            ...p,
            image: catalog.products[0]!.image
          }))
        }
      )
    ).toEqual([])
  })
  it('does not confuse a brand logo with a product when upstream URLs overlap', () => {
    expect(
      replicaLinkIssues(
        `<a href="${catalog.brand.site}"><img src="${catalog.brand.logo}"></a>`,
        {
          ...catalog,
          products: catalog.products.map((p) => ({
            ...p,
            image: catalog.brand.logo
          }))
        }
      )
    ).toEqual([])
  })
  it.each(['Shop Everyday Tallow Balm', 'SHOP BALM'])(
    'retains %s matching when duplicate variants share a destination',
    (label) => {
      const product = catalog.products[0]!
      expect(
        replicaLinkIssues(`<a href="${catalog.brand.site}">${label}</a>`, {
          ...catalog,
          products: [product, { ...product, id: 'balm-variant' }]
        }).join(' ')
      ).toContain('matching catalog product page')
    }
  )
})
