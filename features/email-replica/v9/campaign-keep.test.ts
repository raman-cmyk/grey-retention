// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
const m = vi.hoisted(() => ({ store: vi.fn(), prepared: vi.fn() }))
vi.mock('@/features/onboarding/store-source', () => ({
  ownStoreSource: () => ({ read: m.store })
}))
vi.mock('./campaign-storage', async (original) => ({
  ...(await original<typeof import('./campaign-storage')>()),
  V9CampaignStorage: class {
    read = m.prepared
  }
}))
vi.mock('@/features/figma-design/clone-stage-store', () => ({
  readCloneRuntime: async () => null
}))
vi.mock('@/features/agents/supabase-stores', () => ({
  SupabaseMemoryStore: class {
    brandBook = async () => null
  }
}))
vi.mock('@/features/photo-tags/store', () => ({
  readPhotoTags: async () => []
}))
vi.mock('@/features/campaign-workspace/reference-layout', () => ({
  readReferenceOriginal: async () => null
}))
import type { ReferenceCampaign } from '../campaign-contract'
import type { CampaignDb } from '../campaign-store'
import { verifiedV9Draft } from './campaign'
import { prepareV9Campaign } from './campaign-input'
import { v9ProductProofVersion } from './product-catalog'

/**
 * ONB-202: a v9 campaign reads the store with its own products kept, so an
 * add-on the owner already chose is not "no longer in the catalog". The
 * sample store ends each call right after the read.
 */
const tenant = '00000000-0000-4000-8000-000000000001'
const db = {} as CampaignDb
const row = (over: object) =>
  ({
    id: tenant,
    tenant_id: tenant,
    state: 'ready',
    draft: { html: '<p>Hello</p>' },
    ...over
  }) as unknown as ReferenceCampaign
beforeEach(() => {
  vi.clearAllMocks()
  m.store.mockResolvedValue({ sample: true, products: [] })
})

describe('the products a v9 campaign keeps', () => {
  it('prepares with the setup’s products', async () => {
    const setup = {
      id: tenant,
      title: 'Gifts',
      brief: 'Gifts for winter',
      goal: '',
      date: '2027-02-01',
      time: '10:00',
      products: [
        { id: 'throw', title: 'Linen throw' },
        { id: 'card', title: 'Gift Card' }
      ],
      offer: null,
      audience: { id: 'Engaged90', label: 'Engaged 90 days' }
    }
    await expect(
      prepareV9Campaign(db, row({ checkpoint: { setup } }), undefined)
    ).rejects.toThrow('live brand')
    expect(m.store).toHaveBeenCalledWith(tenant, { keep: ['throw', 'card'] })
  })

  it('checks a saved design with the products it features', async () => {
    m.prepared.mockResolvedValue({
      productProofVersion: v9ProductProofVersion,
      task: { featured_products: ['throw', 'card'] },
      brand: { evidence: { products: [] } }
    })
    await expect(
      verifiedV9Draft(
        db,
        row({
          checkpoint: { v9: { productProofVersion: v9ProductProofVersion } }
        })
      )
    ).rejects.toThrow('live catalog')
    expect(m.store).toHaveBeenCalledWith(tenant, { keep: ['throw', 'card'] })
  })
})
