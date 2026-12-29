// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import {
  inspectedProductAssets,
  reuseProductArtwork,
  wasGeneratedArtworkRejected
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

function database(
  submission = earlier,
  rejected: { id: string; role: string; source_url: string }[] = [],
  ancestors: Record<
    string,
    { id: string; role: string; source_url: string }
  > = {},
  candidateUrl = 'https://example.com/original-render.jpg'
) {
  const results = {
    client_design_assets: [
      {
        id: assetId,
        job_id: priorId,
        path: `${tenantId}/${priorId}/${assetId}`,
        role: 'generated',
        source_url: candidateUrl,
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
      let rejectedQuery = false
      let lookupId = ''
      const query = {
        select: (fields: string) => {
          rejectedQuery =
            table === 'client_design_assets' && fields === 'id,role,source_url'
          return query
        },
        eq: (key: string, value: string) => {
          if (key === 'client_design_jobs.tenant_id') tenant(value)
          if (key === 'id') lookupId = value
          return query
        },
        neq: () => query,
        in: () => query,
        order: (...args: unknown[]) => {
          if (table === 'client_design_assets') orderAssets(...args)
          return query
        },
        limit: () =>
          Promise.resolve({
            data: rejectedQuery ? rejected : results[table],
            error: null
          }),
        range: () => Promise.resolve({ data: results[table], error: null }),
        maybeSingle: () =>
          Promise.resolve({ data: ancestors[lookupId] ?? null, error: null })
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
    // A flow email keeps its review under another name (FLOW-DESIGN-001).
    const flow = {
      ...earlier,
      skill_review: null,
      flow_review: earlier.skill_review
    }
    expect(inspectedProductAssets({ design: flow, qa: earlier.qa })).toEqual([
      assetId
    ])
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

  it('skips other copies of the rejected image and tries the clean catalog', async () => {
    const root = '00000000-0000-4000-8000-000000000007'
    const rejectedParent = '00000000-0000-4000-8000-000000000008'
    const candidateParent = '00000000-0000-4000-8000-000000000009'
    const hosted = (id: string) => `${origin}/api/client-design/assets/${id}`
    const { db, download } = database(
      earlier,
      [
        {
          id: unusedId,
          role: 'generated',
          source_url: hosted(rejectedParent)
        }
      ],
      {
        [rejectedParent]: {
          id: rejectedParent,
          role: 'generated',
          source_url: hosted(root)
        },
        [candidateParent]: {
          id: candidateParent,
          role: 'generated',
          source_url: hosted(root)
        },
        [root]: {
          id: root,
          role: 'generated',
          source_url: 'https://example.com/original-render.jpg'
        }
      },
      hosted(candidateParent)
    )
    vi.mocked(saveClientAsset).mockResolvedValueOnce({
      asset_id: assetId,
      url: origin
    })
    await expect(
      reuseProductArtwork(db, actor, job, origin, inventory, {
        product_id: productId,
        rejected_asset_ids: [unusedId]
      })
    ).resolves.toMatchObject({ source: 'catalog', source_photo_id: cleanId })
    expect(download).not.toHaveBeenCalled()
  })

  it('stops when the rejected image is not registered for this product and job', async () => {
    const { db, download } = database()
    await expect(
      reuseProductArtwork(db, actor, job, origin, inventory, {
        product_id: productId,
        rejected_asset_ids: [unusedId]
      })
    ).rejects.toThrow(
      'Reject only inspected assets registered for this product'
    )
    expect(download).not.toHaveBeenCalled()
  })

  it('recognizes a rejected copy of the existing Gemini output', async () => {
    const generated = `${origin}/api/client-design/generated-product/${jobId}/${productId}`
    const { db } = database(
      earlier,
      [
        {
          id: unusedId,
          role: 'generated',
          source_url: `${origin}/api/client-design/assets/${assetId}`
        }
      ],
      { [assetId]: { id: assetId, role: 'generated', source_url: generated } }
    )
    await expect(
      wasGeneratedArtworkRejected(
        db,
        actor,
        job,
        origin,
        productId,
        [unusedId],
        generated
      )
    ).resolves.toBe(true)
  })
})
