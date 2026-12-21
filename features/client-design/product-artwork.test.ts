// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { ClientDesignDb, DesignJob } from './store'
import type { ProductPhoto } from './product-photos'
import { stealEmailDesignSkill } from './skill-review'

vi.mock('server-only', () => ({}))
const f = vi.hoisted(() => ({
  generate: vi.fn(),
  save: vi.fn(),
  download: vi.fn(),
  normalize: vi.fn()
}))
vi.mock('@/features/email-replica/v9/nano-banana', () => ({
  generateV9Image: f.generate
}))
vi.mock('@/features/ai/budget-ledger', () => ({
  SupabaseBudgetLedger: class {}
}))
vi.mock('./assets', () => ({
  saveClientAsset: f.save,
  downloadClientImage: f.download,
  normalizeClientImage: f.normalize
}))

import { generateClientProductArtwork } from './product-artwork'

const actor = { tenant_id: 'fixture-store', actor_id: 'fixture-owner' }
const job = {
  id: '00000000-0000-4000-8000-000000000001',
  campaign_id: '00000000-0000-4000-8000-000000000002',
  playbook: { skill_pack: stealEmailDesignSkill.prompt_pack_sha256 }
} as DesignJob
const product = '00000000-0000-4000-8000-000000000003'
const source: ProductPhoto = {
  id: '1'.repeat(64),
  url: 'https://catalog.example/serum.jpg',
  shopify_image_id: null,
  shopify_product_id: null,
  shopify_variant_ids: [],
  kind: 'packshot',
  has_claims: false,
  promotional_words: [],
  blank: false
}
const db = {} as ClientDesignDb
const input: Parameters<typeof generateClientProductArtwork>[5] = {
  product_id: product,
  source_photo_id: source.id,
  prompt: 'Photograph the attached bottle on an ivory plinth.',
  aspect_ratio: '4:3',
  label_text: ['EXAMPLE SERUM'],
  skill_entry_sha256: stealEmailDesignSkill.entry_sha256,
  skill_revision: stealEmailDesignSkill.prompt_pack_sha256
}
const run = (overrides: Partial<typeof input> = {}) =>
  generateClientProductArtwork(
    db,
    actor,
    job,
    'https://gros.example',
    [
      {
        product_id: product,
        photos: [source],
        variants: [],
        cutout: null,
        all_photos_have_claims: false
      }
    ],
    { ...input, ...overrides }
  )

beforeEach(() => {
  vi.resetAllMocks()
  vi.stubEnv('GEMINI_API_KEY', 'fixture')
  vi.stubEnv('GROS_CLIENT_DESIGN_GEMINI_PRODUCT_TENANTS', actor.tenant_id)
})
afterEach(() => vi.unstubAllEnvs())

it('does not spend with only a background opt-in or a source that is not linked to the selected product', async () => {
  vi.stubEnv('GROS_CLIENT_DESIGN_GEMINI_PRODUCT_TENANTS', 'another-store')
  vi.stubEnv('GROS_CLIENT_DESIGN_GEMINI_TENANTS', actor.tenant_id)
  await expect(run()).rejects.toThrow('unavailable')
  vi.stubEnv('GROS_CLIENT_DESIGN_GEMINI_PRODUCT_TENANTS', actor.tenant_id)
  await expect(run({ source_photo_id: '2'.repeat(64) })).rejects.toThrow(
    'exact synced photo'
  )
  await expect(run({ skill_revision: '3'.repeat(64) })).rejects.toThrow(
    'installed Steal'
  )
  expect(f.save).not.toHaveBeenCalled()
  expect(f.download).not.toHaveBeenCalled()
  expect(f.generate).not.toHaveBeenCalled()
})

it('edits the exact catalog image through Gemini and registers it under the selected product', async () => {
  f.download.mockResolvedValue(Buffer.from('catalog bytes'))
  f.normalize.mockResolvedValue({
    data: Buffer.from('normalized catalog'),
    contentType: 'image/webp'
  })
  f.generate.mockResolvedValue({
    image: { base64: Buffer.from('gemini result').toString('base64') }
  })
  f.save.mockImplementation(async (_db, _actor, _job, _origin, asset) => ({
    asset_id: 'registered',
    bytes: await asset.read()
  }))
  await expect(run()).resolves.toMatchObject({
    asset_id: 'registered',
    bytes: Buffer.from('gemini result')
  })
  expect(f.download).toHaveBeenCalledExactlyOnceWith(source.url)
  expect(f.generate).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      tenant: actor.tenant_id,
      group: { kind: 'reference-email', id: job.campaign_id },
      operationId: `ai:client-design:gemini-product:${job.id}:${product}`,
      art: expect.objectContaining({
        mode: 'edit_with_reference',
        prompt: expect.stringContaining(
          'Exclude additional products, promotional callouts'
        ),
        reference_photo_ids: [source.id],
        label_text: ['EXAMPLE SERUM']
      }),
      owned: new Map([
        [
          source.id,
          {
            mediaType: 'image/webp',
            base64: Buffer.from('normalized catalog').toString('base64')
          }
        ]
      ])
    }),
    expect.objectContaining({ ledger: expect.any(Object) })
  )
  expect(f.save).toHaveBeenCalledWith(
    db,
    actor,
    job,
    'https://gros.example',
    expect.objectContaining({
      role: 'generated',
      productId: product,
      sourcePhotoId: source.id
    })
  )
})
