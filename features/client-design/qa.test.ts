// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { previewFooterTags } from '@/features/blocks/klaviyo-tags'
import { checkClientDesign, emailAddresses, type DesignQaContext } from './qa'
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
  assets: [
    {
      id: 'asset',
      url: img,
      role: 'catalog',
      product_id: product.id,
      verified_product: true
    }
  ],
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
  it('takes his own words in an email about no product (GROS-ASK-005)', () => {
    const shop = 'utm_source=gros&utm_medium=email&utm_campaign=openday'
    const page = (words: string, href = `https://store.example/?${shop}`) => ({
      ...make(
        `<div style="color:#222222;background-color:#ffffff"><h1>Open day</h1><p>${words}</p><p><a href="${href}">Come and see us</a> <a href="https://store.example/?${shop}">Visit the store</a></p></div>`
      ),
      asset_ids: []
    })
    const found = (draft: DesignSubmission, ownerMessage?: string) =>
      checkClientDesign(draft, {
        ...context,
        showProducts: 'none',
        ownerMessage,
        maxDiscountPercent: 20
      }).issues.map((i) => i.check)
    const said =
      'Open day on January 16. Entry is $15. 20% off everything that day. Sign up at tickets.example.com/openday.'
    const signUp = 'https://tickets.example.com/openday'
    const his = page('Entry is $15, and 20% off everything that day.', signUp)
    expect(found(his, said)).toEqual([])
    // The same words are refused when he never said them.
    expect(found(his, 'Open day on January 16.')).toEqual(
      expect.arrayContaining(['links', 'prices', 'claims'])
    )
    // Another discount than his is never made up, also within his max.
    expect(found(page('Take 15% off that day.'), said)).toContain('claims')
    expect(
      found(page('Take 30% off everything.'), '30% off everything.')
    ).toContain('claims')
  })
  it('lets a flow email about the brand do without products (FLOW-109)', () => {
    const bare = {
      ...make(
        '<div style="color:#222222;background-color:#ffffff"><h1>Good to have you here</h1><p><a href="https://store.example/?utm_source=gros&utm_medium=email&utm_campaign=welcome">Visit the store</a></p></div>'
      ),
      asset_ids: []
    }
    const second = { ...product, id: 'second', title: 'Night Balm' }
    const two = { ...context, products: [product, second], omitPrices: true }
    const found = (draft: DesignSubmission, over: object) =>
      checkClientDesign(draft, { ...two, ...over }).issues.map((i) => i.check)
    expect(found(bare, { showProducts: 'none' })).toEqual([])
    expect(found(bare, { showProducts: 'some' })).toEqual(['products'])
    // One of the two is enough for a flow, never for an ordinary campaign.
    const one = make(fragment.replace('<p>$24.00</p>', ''))
    expect(found(one, { showProducts: 'some' })).toEqual([])
    expect(found(one, {})).toEqual(['products'])
  })
  it('refuses a link that only Outlook would draw', () => {
    const outlook = make(
      `${fragment}<!--[if mso]><v:roundrect href="https://x.example/a"></v:roundrect><![endif]-->`
    )
    expect(checkClientDesign(outlook, context).issues).toEqual([
      expect.objectContaining({ check: 'markup' })
    ])
    const layout = make(
      `<!--[if mso]><table width="600"><tr><td><![endif]-->${fragment}<!--[if mso]></td></tr></table><![endif]-->`
    )
    expect(checkClientDesign(layout, context).issues).toEqual([])
  })
  it('reads every address in an email, or refuses markup it cannot vouch for', () => {
    const scenery = 'https://x.example/scenery.png'
    expect(
      emailAddresses(
        make(
          `<!--[if mso]><table width="600"><![endif]--><img alt="A > B" src="${img}"><p style="background-image:url('${scenery}')">x</p><a href="${link}">Shop</a>`
        ).html
      )
    ).toEqual({
      images: expect.arrayContaining([img, scenery]),
      links: [link]
    })
    for (const bad of [
      '<script>1</script>',
      '<!--[if mso]><v:fill src="https://x.example/a.png"/><![endif]-->',
      '<table><tr><td background="https://x.example/a.png">x</td></tr></table>',
      '<p style="background:url(https://x.example/a.png)">x</p>',
      '<p>{% include "x" %}</p>'
    ])
      expect(emailAddresses(make(bad).html)).toBeNull()
  })
  it('requires the featured product in both the gift hero and each linked gift card', () => {
    const scenery = 'https://gros.example/api/client-design/assets/scenery'
    const candidate = make()
    candidate.sections[0]!.id = 'elsewhere'
    const hero = {
      id: 'gift-hero',
      kind: 'live_text' as const,
      html: `<div style="background-image:url(${scenery})"><a href="${link}">Pick a scent</a></div>`,
      link,
      alt: null
    }
    const cards = ['first', 'second', 'third'].map((name) => ({
      id: `gift-${name}`,
      kind: 'image' as const,
      html: `<a href="${link}"><img src="${scenery}" alt="Wrapped gift ${name}"></a>`,
      link,
      alt: null
    }))
    const cta = {
      id: 'gift-cta',
      kind: 'button' as const,
      html: `<a href="${link}">See all scents</a>`,
      link,
      alt: null
    }
    const sections = [hero, ...cards, cta]
    const added = sections.map(({ html }) => html).join('')
    candidate.sections.push(...sections)
    candidate.html = candidate.html.replace('</body>', added + '</body>')
    candidate.asset_ids.push('scenery')
    const productQa: DesignQaContext = {
      ...context,
      requireProductPlacements: true,
      assets: [
        ...context.assets,
        { id: 'scenery', url: scenery, role: 'generated', product_id: null }
      ]
    }
    const failures = checkClientDesign(candidate, productQa).issues.filter(
      ({ check }) => check === 'products'
    )
    expect(failures.map(({ where }) => where)).toEqual(
      [hero, ...cards].map(({ id }) => id)
    )

    const jar = `<img src="${img}" alt="Everyday Balm jar">`
    const placements = [
      hero.html.replace('</div>', jar + '</div>'),
      ...cards.map(({ html }) => html.replace(scenery, img)),
      cta.html
    ]
    candidate.html = candidate.html.replace(added, placements.join(''))
    for (const [index, section] of sections.entries())
      section.html = placements[index]!
    expect(
      checkClientDesign(candidate, productQa).issues.filter(
        ({ check }) => check === 'products'
      )
    ).toEqual([])
  })

  it('accepts compare-at pricing and currency variants in multiple cards', () => {
    const withPrices = fragment.replace('$24.00', 'USD 24.000 <s>$30.00</s>')
    const candidate = make(withPrices)
    const second = withPrices
      .replace('USD 24.000', '24.00 USD')
      .replace('Shop balm', 'Browse balm')
    candidate.html = candidate.html.replace('</body>', second + '</body>')
    candidate.sections.push({
      id: 'second',
      kind: 'live_text',
      html: second,
      link: product.url,
      alt: null
    })
    const priced = {
      ...context,
      products: [{ ...product, compareAt: '$30.00' }]
    }
    expect(
      checkClientDesign(candidate, priced).issues.filter(
        (i) => i.check === 'prices'
      )
    ).toEqual([])
    const bad = make(withPrices.replace('$30.00', '$31.00'))
    expect(
      checkClientDesign(bad, priced).issues.find((i) => i.check === 'prices')
        ?.message
    ).toContain('price $31.00, product Everyday Balm')
  })
  it('locates an unsupported attribute, link, and tag in the submitted HTML', () => {
    const modified = fragment
      .replace('<div ', '<div background="https://cdn.example/photo.jpg" ')
      .replace(link, 'https://outside.example/unknown')
      .replace('</div>', '{% unsupported %}</div>')
    const issues = checkClientDesign(make(modified), context).issues
    expect(issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          where: 'hero',
          found: expect.stringContaining('background='),
          allowed: expect.stringContaining('background-image')
        }),
        expect.objectContaining({
          where: 'hero',
          found: 'https://outside.example/unknown',
          allowed: expect.stringContaining('HTTPS')
        }),
        expect.objectContaining({
          where: 'hero',
          found: '{% unsupported %}',
          allowed: expect.stringContaining('unsubscribe')
        })
      ])
    )
    expect(
      issues.every((issue) => issue.where && issue.found && issue.allowed)
    ).toBe(true)
  })
  it('allows the owner’s exact social profile without treating it as a shop link', () => {
    const social = 'https://instagram.com/fixture'
    const design = make(fragment + `<p><a href="${social}">Instagram</a></p>`)
    const result = checkClientDesign(design, {
      ...context,
      socialLinks: [social]
    })
    expect(result.issues).toEqual([])
    expect(result.links).not.toContain(social)
    expect(
      checkClientDesign(design, {
        ...context,
        socialLinks: [social + '-other']
      }).issues
    ).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ check: 'links', found: social })
      ])
    )
  })
  it('accepts Klaviyo custom footer labels and keeps them visible in previews', () => {
    const design = make()
    design.html = design.html.replace(
      footer,
      "<p>{{ organization.name }} {{ organization.full_address }}</p><p>{% unsubscribe 'Unsubscribe here.' %} {% manage_preferences 'Set preferences' %} {% web_view 'Open in browser' %}</p>"
    )
    expect(checkClientDesign(design, context).issues).toEqual([])
    expect(previewFooterTags(design.html, 'Fixture Store')).toMatch(
      />Unsubscribe here\.<\/a>.*>Set preferences<\/a>.*>Open in browser<\/a>/
    )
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
  it('accepts the hosted logo, registered hero art, and two priced cards side by side', () => {
    const serum = {
      ...product,
      id: 'serum',
      title: 'Serum',
      price: '$18.00',
      url: 'https://store.example/serum'
    }
    const serumImg = 'https://gros.example/api/client-design/assets/serum'
    const logo = 'https://gros.example/api/client-design/assets/logo'
    const artwork = 'https://gros.example/api/client-design/assets/background'
    const first = `<td width="175">${fragment}</td>`
    const second = `<td width="175"><img src="${serumImg}" alt="Serum bottle"><p>$18.00</p><p><a href="${link.replace(product.url, serum.url)}">Shop serum</a></p></td>`
    const html = `<img src="${logo}" alt="Fixture Store"><table role="presentation" style="background-image:url('${artwork}')"><tr>${first}${second}</tr></table>`
    const design = make(html)
    design.asset_ids.push('logo', 'background', 'serum')
    design.sections = [first, second].map((part, index) => ({
      id: 'card_' + index,
      kind: 'live_text',
      html: part,
      link: null,
      alt: null
    }))
    const approved = {
      ...context,
      requireBrandLogo: true,
      brandLogoIds: ['logo'],
      products: [product, serum],
      assets: [
        ...context.assets,
        { id: 'logo', role: 'lifestyle', product_id: null, url: logo },
        { id: 'background', role: 'generated', product_id: null, url: artwork },
        {
          id: 'serum',
          role: 'catalog',
          product_id: serum.id,
          url: serumImg,
          verified_product: true
        }
      ]
    }
    expect(checkClientDesign(design, approved).issues).toEqual([])
    design.html = design.html.replace(
      artwork,
      'https://outside.example/art.jpg'
    )
    expect(
      checkClientDesign(design, approved).issues.map((issue) => issue.check)
    ).toContain('images')
  })
})
