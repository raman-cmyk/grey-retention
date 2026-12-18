// @vitest-environment node
import sharp from 'sharp'
import { expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
const mocks = vi.hoisted(() => ({
  download: vi.fn(),
  save: vi.fn(),
  read: vi.fn()
}))
vi.mock('./assets', async (original) => ({
  ...(await original<typeof import('./assets')>()),
  downloadClientImage: mocks.download,
  saveClientAsset: mocks.save,
  hostedClientAsset: mocks.read
}))
import {
  brandPhotoPage,
  catalogPhotoEntries,
  openBrandPhoto
} from './brand-photos'
import type { ProductPhoto } from './product-photos'

const source: ProductPhoto = {
  id: 'source',
  url: 'https://cdn.shopify.com/file/balm.png',
  shopify_image_id: '1',
  shopify_product_id: '2',
  shopify_variant_ids: ['3'],
  kind: 'packshot',
  has_claims: false,
  promotional_words: [],
  blank: false
}
const inventory = [
  {
    product_id: 'balm',
    variants: [{ id: '3', title: 'Unscented' }],
    photos: [
      source,
      {
        ...source,
        id: 'promo',
        url: 'https://cdn.shopify.com/file/banner.png',
        has_claims: true
      }
    ],
    cutout: {
      ...source,
      url: 'https://storage.example/real-cutout.png?signed=1',
      kind: 'cutout',
      has_claims: false
    },
    all_photos_have_claims: false
  }
]
const actor = { tenant_id: 'tenant', actor_id: 'actor' }
const job = { id: 'job', campaign_id: 'campaign' } as Parameters<
  typeof openBrandPhoto
>[2]
const origin = 'https://gros.example'
const entries = catalogPhotoEntries(inventory, [], new Set(['balm']))
const png = () =>
  sharp(Buffer.from([0, 0, 0, 200, 0, 0, 0, 200, 0, 0, 0, 200]), {
    raw: { width: 2, height: 2, channels: 3 }
  })
    .png()
    .toBuffer()

it('lists exact variants and separate cutout IDs without exposing original file URLs', () => {
  const response = brandPhotoPage(entries, { source: 'catalog', offset: 0 })
  expect(response).toMatchObject({
    next_offset: null,
    photos: [
      {
        photo_id: 'source',
        source_photo_id: 'source',
        usage: 'email_or_reference',
        variant_names: ['Unscented']
      },
      {
        photo_id: expect.not.stringMatching(/^source$/),
        source_photo_id: 'source',
        kind: 'cutout',
        usage: 'email_or_reference'
      },
      { photo_id: 'promo', usage: 'reference_only' }
    ]
  })
  expect(response.photos.every((photo) => !('url' in photo))).toBe(true)
  expect(
    catalogPhotoEntries(inventory, [], new Set()).every(
      ({ usage }) => usage === 'reference_only'
    )
  ).toBe(true)
})

it('opens promotional product art inline through a private JPEG preview even when placement is requested', async () => {
  mocks.save.mockClear()
  mocks.download.mockResolvedValueOnce(await png())
  const upload = vi.fn().mockResolvedValue({ error: null })
  const createSignedUrl = vi.fn().mockResolvedValue({
    data: { signedUrl: 'https://storage.example/signed.jpg' },
    error: null
  })
  const db = {
    storage: { from: vi.fn(() => ({ upload, createSignedUrl })) }
  } as unknown as Parameters<typeof openBrandPhoto>[0]
  const photo = entries.find(({ photo_id }) => photo_id === 'promo')!
  const result = await openBrandPhoto(
    db,
    actor,
    job,
    origin,
    inventory,
    photo,
    true
  )
  expect(result.brief).toMatchObject({
    photo_id: 'promo',
    usage: 'reference_only',
    preview_url: 'https://storage.example/signed.jpg',
    visual: { format: 'photo' }
  })
  expect(result.images[0]).toMatchObject({
    type: 'image',
    mimeType: 'image/jpeg'
  })
  expect(upload).toHaveBeenCalledWith(
    'tenant/campaign/claude-brand-promo.jpg',
    expect.any(Buffer),
    { contentType: 'image/jpeg', upsert: true }
  )
  expect(mocks.save).not.toHaveBeenCalled()
})

it('registers the hosted cutout with the original product and source photo', async () => {
  const db = {} as Parameters<typeof openBrandPhoto>[0]
  mocks.save.mockResolvedValueOnce({
    asset_id: 'hosted',
    url: origin + '/image'
  })
  const bytes = await png()
  mocks.read.mockResolvedValueOnce({ arrayBuffer: async () => bytes })
  const cutout = entries.find(({ kind }) => kind === 'cutout')!
  await expect(
    openBrandPhoto(db, actor, job, origin, inventory, cutout, true)
  ).resolves.toMatchObject({ brief: { asset_id: 'hosted' } })
  expect(mocks.save).toHaveBeenLastCalledWith(db, actor, job, origin, {
    url: 'https://storage.example/real-cutout.png',
    role: 'catalog',
    productId: 'balm',
    sourcePhotoId: 'source',
    read: expect.any(Function)
  })
})

it('refuses a stored upload path from another workspace before reading storage', async () => {
  const from = vi.fn()
  const db = { storage: { from } } as unknown as Parameters<
    typeof openBrandPhoto
  >[0]
  await expect(
    openBrandPhoto(
      db,
      actor,
      job,
      origin,
      inventory,
      {
        photo_id: 'foreign',
        source: 'upload',
        kind: 'lifestyle',
        label: null,
        usage: 'reference_only',
        product_id: null,
        has_claims: null,
        storagePath: 'foreign/file.png'
      },
      false
    )
  ).rejects.toThrow('unavailable in the workspace')
  expect(from).not.toHaveBeenCalled()
})
