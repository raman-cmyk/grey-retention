// @vitest-environment node
import sharp from 'sharp'
import { expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
vi.mock('@/features/popups/photo-check-worker', () => ({
  pictureFor: vi.fn()
}))
import { pictureFor } from '@/features/popups/photo-check-worker'
import { productPhotoOptions } from './product-source-previews'
import { assetProductSource, type ProductPhoto } from './product-photos'

const photo: ProductPhoto = {
  id: 'fixture-source',
  url: 'https://cdn.shopify.com/s/files/1/fixture.png',
  shopify_image_id: '42',
  shopify_product_id: '34',
  shopify_variant_ids: [],
  kind: 'other',
  has_claims: null,
  promotional_words: [],
  blank: false
}

it('recovers a formerly unsupported catalog photo as a signed reference only', async () => {
  const bytes = await sharp(
    Buffer.from([0, 0, 0, 200, 0, 0, 0, 200, 0, 0, 0, 200]),
    { raw: { width: 2, height: 2, channels: 3 } }
  )
    .png()
    .toBuffer()
  vi.mocked(pictureFor).mockResolvedValue({
    mediaType: 'image/png',
    base64: bytes.toString('base64')
  })
  const signed = 'https://assets.example/signed-reference.jpg'
  const createSignedUrl = vi
    .fn()
    .mockResolvedValueOnce({ data: null, error: { status: 404 } })
    .mockResolvedValueOnce({ data: { signedUrl: signed }, error: null })
  const upload = vi.fn().mockResolvedValue({ error: null })
  const db = {
    storage: { from: () => ({ createSignedUrl, upload }) }
  } as unknown as Parameters<typeof productPhotoOptions>[0]
  const inventory = {
    product_id: 'listed-product',
    variants: [],
    all_photos_have_claims: false,
    photos: [photo],
    cutout: null
  }
  const options = await productPhotoOptions(db, 'tenant/campaign', inventory)
  expect(options).toEqual([
    expect.objectContaining({
      id: photo.id,
      url: signed,
      original_catalog_url: photo.url,
      usage: 'reference_only',
      has_claims: null
    })
  ])
  expect(upload).toHaveBeenCalledWith(
    `tenant/campaign/claude-product-source-${photo.id}.jpg`,
    expect.any(Buffer),
    { contentType: 'image/jpeg', upsert: true }
  )
  expect(() =>
    assetProductSource([inventory], {
      image_url: photo.url,
      product_id: inventory.product_id,
      role: 'catalog'
    })
  ).toThrow('without claims')
  expect(
    assetProductSource([inventory], {
      image_url: 'https://assets.example/derived.jpg',
      product_id: inventory.product_id,
      role: 'generated',
      source_photo_id: photo.id
    })
  ).toMatchObject({ recoverySource: photo })
})
