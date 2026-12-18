import { expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
vi.mock('@/features/cutouts/store', () => ({
  readEmailCutouts: async () => []
}))
import {
  assetProductSource,
  readClientProductPhotos,
  reachablePhotoUrl
} from './product-photos'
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

it('uses checked legacy gallery photos linked to the exact product when the manifest is missing', async () => {
  const primary = 'https://cdn.shopify.com/store/primary.png'
  const legacy = 'https://cdn.shopify.com/store/legacy.png'
  const rows = [
    { url: primary, product_id: 'balm', source: 'catalog', status: 'failed' },
    {
      url: legacy,
      product_id: 'balm',
      source: 'gallery',
      status: 'done',
      checked_by: 'model',
      kind: 'packshot',
      promotional_words: []
    },
    {
      url: 'https://cdn.shopify.com/store/unrelated.png',
      product_id: 'other',
      source: 'gallery',
      status: 'done',
      checked_by: 'model',
      promotional_words: []
    }
  ]
  const filter = vi.fn().mockReturnValue({
    order: () => ({
      order: () => ({ limit: async () => ({ data: rows, error: null }) })
    })
  })
  const db = {
    from: (table: string) => ({
      select: () => ({
        eq: () => ({
          in:
            table === 'product_galleries'
              ? async () => ({
                  data: [{ product_id: 'balm', shopify_manifest: null }],
                  error: null
                })
              : filter
        })
      })
    })
  } as unknown as Parameters<typeof readClientProductPhotos>[0]
  const product = { id: 'balm', image: primary } as Parameters<
    typeof readClientProductPhotos
  >[2][number]
  const inventory = await readClientProductPhotos(db, 'fixture-tenant', [
    product
  ])
  expect(filter).toHaveBeenCalledWith('product_id', ['balm'])
  expect(inventory[0]?.photos).toEqual([
    expect.objectContaining({
      url: legacy,
      kind: 'packshot',
      has_claims: false,
      shopify_image_id: null
    })
  ])
  expect(
    assetProductSource(inventory, {
      role: 'catalog',
      product_id: 'balm',
      image_url: legacy
    })
  ).toMatchObject({ productId: 'balm' })
})
