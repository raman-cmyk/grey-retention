// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import {
  inspectedProductAssets,
  reuseProductArtwork
} from './reusable-product-artwork'
import { ClientImageUnavailable, saveClientAsset } from './assets'
import type { ProductInventory } from './product-photos'
import type { ClientDesignDb, DesignJob } from './store'

vi.mock('server-only', () => ({}))
vi.mock('./assets', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./assets')>()),
  saveClientAsset: vi.fn()
}))

const assetId = '00000000-0000-4000-8000-000000000001'
const unusedId = '00000000-0000-4000-8000-000000000002'
const productId = '00000000-0000-4000-8000-000000000003'
const sourceId = 'a'.repeat(64)
const cleanId = 'b'.repeat(64)
const tenantId = '00000000-0000-4000-8000-000000000004'
const jobId = '00000000-0000-4000-8000-000000000005'
const priorId = '00000000-0000-4000-8000-000000000006'
const actor = { tenant_id: tenantId, actor_id: tenantId }
const job = { id: jobId } as DesignJob
const origin = 'https://example.com'
const inspected = {
  asset_id: assetId,
  inspected_at_render_size: true,
  promotional_text: []
}
const earlier = {
  job_id: priorId,
  asset_ids: [assetId],
  skill_review: { images: [inspected, { ...inspected, asset_id: unusedId }] },
  qa: { issues: [{ check: 'brief' }] }
}
const photo = {
  url: 'https://cdn.shopify.com/clean.png',
  shopify_image_id: null,
  shopify_product_id: null,
  shopify_variant_ids: ['1'],
  id: cleanId,
  kind: 'packshot',
  has_claims: false,
  promotional_words: [],
  blank: false
}
const inventory: ProductInventory = [
  {
    product_id: productId,
    variants: [{ id: '1', title: 'Default' }],
    photos: [photo, { ...photo, id: sourceId, has_claims: true }],
    cutout: null,
    all_photos_have_claims: false
  }
]

function database(submission = earlier) {
  const results = {
    client_design_assets: [
      {
        id: assetId,
        job_id: priorId,
        path: `${tenantId}/${priorId}/${assetId}`,
        role: 'generated',
        source_photo_id: sourceId
      }
    ],
    client_design_submissions: [submission]
  }
  const tenant = vi.fn()
  const orderAssets = vi.fn()
  const download = vi.fn(async () => ({
    data: new Blob(['image']),
    error: null
  }))
  const db = {
    from: (table: keyof typeof results) => {
      const query = {
        select: () => query,
        eq: (key: string, value: string) => {
          if (key === 'client_design_jobs.tenant_id') tenant(value)
          return query
        },
        neq: () => query,
        in: () => query,
        order: (...args: unknown[]) => {
          if (table === 'client_design_assets') orderAssets(...args)
          return query
        },
        limit: () => Promise.resolve({ data: results[table], error: null }),
        range: () => Promise.resolve({ data: results[table], error: null })
      }
      return query
    },
    storage: { from: () => ({ download }) }
  } as unknown as ClientDesignDb
  return { db, tenant, orderAssets, download }
}

describe('product artwork reuse', () => {
  it('accepts only used and inspected artwork without printed claims or product QA issues', () => {
    expect(inspectedProductAssets({ design: earlier, qa: earlier.qa })).toEqual(
      [assetId]
    )
    expect(
      inspectedProductAssets({
        design: earlier,
        qa: { issues: [{ check: 'products' }] }
      })
    ).toEqual([])
    expect(
      inspectedProductAssets({
        design: {
          ...earlier,
          skill_review: {
            images: [{ ...inspected, promotional_text: ['50% off'] }]
          }
        },
        qa: earlier.qa
      })
    ).toEqual([])
  })

  it('checks the newest verified workspace draft before a clean catalog photo', async () => {
    const { db, tenant, orderAssets, download } = database()
    vi.mocked(saveClientAsset).mockResolvedValueOnce({
      asset_id: assetId,
      url: origin
    })
    await expect(
      reuseProductArtwork(db, actor, job, origin, inventory, {
        product_id: productId
      })
    ).resolves.toMatchObject({
      source: 'saved_draft',
      source_photo_id: sourceId
    })
    expect(tenant).toHaveBeenCalledWith(tenantId)
    expect(orderAssets).toHaveBeenNthCalledWith(
      1,
      'client_design_jobs(created_at)',
      { ascending: false }
    )
    expect(download).toHaveBeenCalledWith(`${tenantId}/${priorId}/${assetId}`)
  })

  it('uses the clean catalog if earlier artwork fails QA and reports when the catalog image is gone', async () => {
    const { db, download } = database({
      ...earlier,
      qa: { issues: [{ check: 'images' }] }
    })
    vi.mocked(saveClientAsset)
      .mockResolvedValueOnce({ asset_id: assetId, url: origin })
      .mockRejectedValueOnce(new ClientImageUnavailable('HTTP 404'))
    const lookup = () =>
      reuseProductArtwork(db, actor, job, origin, inventory, {
        product_id: productId
      })
    await expect(lookup()).resolves.toMatchObject({
      source: 'catalog',
      source_photo_id: cleanId
    })
    await expect(lookup()).resolves.toBeNull()
    expect(download).not.toHaveBeenCalled()
  })
})
