import { expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
import { checkClientDesign, type DesignQaContext } from './qa'
import { assetProductSource, hasVerifiedProductPhoto } from './product-photos'
import type { DesignSubmission } from './contracts'

// The failed HeavenTallow workflow, reproduced with a synthetic catalog and assets.
it('accepts sourced product artwork, the real compare-at price and custom legal links', () => {
  const product = {
    id: 'balm',
    title: '100% Grass-Fed Balm',
    price: '$28.99',
    compareAt: '$30.00',
    image: 'https://cdn.shopify.com/products/fixture.png',
    url: 'https://brand.example/products/fixture',
    featurable: true
  }
  const inventory = [
    {
      product_id: product.id,
      all_photos_have_claims: true,
      variants: [],
      cutout: null,
      photos: [
        {
          id: 'original',
          url: product.image,
          kind: 'infographic',
          has_claims: true,
          promotional_words: ['Guaranteed results'],
          blank: false,
          shopify_image_id: '5',
          shopify_product_id: '10',
          shopify_variant_ids: ['22']
        }
      ]
    }
  ]
  const provenance = assetProductSource(inventory, {
    role: 'generated',
    product_id: product.id,
    source_photo_id: 'original',
    image_url: 'https://art-provider.example/result.png'
  })!
  const generated = {
    id: 'ready-art',
    role: 'generated',
    product_id: provenance.productId,
    source_photo_id: provenance.sourcePhotoId,
    url: 'https://gros.example/api/client-design/assets/ready-art'
  }
  const verified_product = hasVerifiedProductPhoto(inventory, generated)
  expect(verified_product).toBe(true)
  expect(
    hasVerifiedProductPhoto(inventory, { ...generated, role: 'design' })
  ).toBe(false)
  expect(
    hasVerifiedProductPhoto(inventory, {
      ...generated,
      source_photo_id: 'some-other-photo'
    })
  ).toBe(false)
  const card = `<div style="color:#222222;background-color:#ffffff"><h1>${product.title}</h1><img src="${generated.url}" alt="Balm jar" width="100" height="100"><p>$28.99 <s>$30.00</s></p><a href="${product.url}?utm_source=gros&amp;utm_medium=email&amp;utm_campaign=test">Shop balm</a></div>`
  const footer =
    "<p>{{ organization.name }} {{ organization.full_address }}</p><p>{% unsubscribe 'Unsubscribe here.' %} {% manage_preferences 'Set preferences' %} {% web_view 'Read online' %}</p>"
  const candidate: DesignSubmission = {
    job_id: 'fixture',
    lease_token: 'fixture',
    version: 1,
    subject: 'Your evening balm',
    preview_text: 'Meet the balm in our skincare collection',
    html: `<!doctype html><html lang="en"><head><title>Evening balm</title></head><body>${card}${footer}</body></html>`,
    sections: [
      {
        id: 'product-card',
        kind: 'live_text',
        html: card,
        link: product.url,
        alt: null
      }
    ],
    asset_ids: [generated.id],
    notes: ''
  }
  const context: DesignQaContext = {
    store: {
      brand: { name: 'Fixture Brand', site: 'https://brand.example' },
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
    assets: [{ ...generated, verified_product }],
    sendAt: '2099-01-01T10:00:00Z',
    offer: null
  }
  expect(checkClientDesign(candidate, context).issues).toEqual([])
})
