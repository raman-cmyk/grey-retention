import { expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
import { assetProductSource, reachablePhotoUrl } from './product-photos'
import { shopifyGallery } from '@/features/photo-tags/gallery'

it('gets product and variant associations from Shopify records', () => {
  expect(
    shopifyGallery({
      product: {
        id: 55,
        variants: [{ id: 9, title: 'Unscented', image_id: 14 }],
        images: [
          {
            id: 14,
            product_id: 55,
            src: 'https://cdn.shopify.com/products/balm.jpg'
          },
          {
            id: 17,
            product_id: 99,
            src: 'https://cdn.shopify.com/products/other.jpg'
          }
        ]
      }
    })
  ).toEqual({
    shopify_product_id: '55',
    variants: [{ id: '9', title: 'Unscented' }],
    photos: [
      {
        url: 'https://cdn.shopify.com/products/balm.jpg',
        position: 0,
        shopify_image_id: '14',
        shopify_product_id: '55',
        shopify_variant_ids: ['9']
      }
    ]
  })
  expect(reachablePhotoUrl('https://cutouts.gros.invalid/balm.png')).toBe(false)
})

it('allows a generated image to cite the exact synced photo even if its source has claims', () => {
  const photo = {
    id: 'source',
    url: 'https://cdn.shopify.com/products/balm.jpg',
    kind: 'infographic',
    has_claims: true,
    promotional_words: ['Sale'],
    blank: false,
    shopify_image_id: '14',
    shopify_product_id: '55',
    shopify_variant_ids: ['9']
  }
  const inventory = [
    {
      product_id: 'balm',
      all_photos_have_claims: true,
      variants: [],
      photos: [photo],
      cutout: null
    }
  ]
  const generated = {
    image_url: 'https://asset.example/image.png',
    product_id: 'balm',
    source_photo_id: 'source',
    role: 'generated' as const
  }
  expect(assetProductSource(inventory, generated)).toEqual({
    productId: 'balm',
    sourcePhotoId: 'source'
  })
  expect(() =>
    assetProductSource(inventory, {
      ...generated,
      source_photo_id: 'unrelated'
    })
  ).toThrow(/exact product/)
  expect(() =>
    assetProductSource(inventory, {
      image_url: photo.url,
      role: 'catalog',
      product_id: 'balm'
    })
  ).toThrow(/without claims/)
  expect(() =>
    assetProductSource(inventory, {
      image_url: 'https://cdn.shopify.com/products/other.jpg',
      role: 'lifestyle',
      product_id: 'balm'
    })
  ).toThrow(/synced/)
})
