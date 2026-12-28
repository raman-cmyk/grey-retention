import { beforeEach, describe, expect, it, vi } from 'vitest'

const mock = vi.hoisted(() => ({
  byIndustry: vi.fn(),
  byId: vi.fn(),
  workspace: vi.fn(),
  inPack: vi.fn()
}))
vi.mock('server-only', () => ({}))
vi.mock('./data', () => ({
  readCatalogIndustry: mock.byIndustry,
  readCatalogItem: mock.byId
}))
vi.mock('@/features/design-packs/access', () => ({
  emailInShownPack: mock.inPack
}))
vi.mock('@/features/onboarding/suggested-competitors', () => ({
  readWorkspaceNiche: mock.workspace
}))

import { emptyCatalogLabels } from './contracts'
import type { CatalogDb, CatalogRow } from './data'
import { readCatalogNiche, readCatalogReference } from './references'

const id = '6c72ec90-a2ea-4a6d-b815-baac41120d91'
const path = `previews/${id}.jpg`
const imageUrl = 'https://assets.example.test/signed-preview'
const image: CatalogRow = {
  id,
  kind: 'upload',
  source_key: 'upload:image:example',
  title: 'Autumn routine.png',
  source_path: 'originals/example',
  preview_path: path,
  source_data: { name: 'Autumn routine.png' },
  created_by: '00000000-0000-4000-8000-000000000001',
  created_at: '2026-12-05T15:00:00Z',
  labels: {
    ...emptyCatalogLabels,
    brand: 'Example Skincare',
    industry: 'skincare',
    summary: 'An email about a fall routine.'
  }
}

const services = () => {
  const bucket = {
    createSignedUrl: vi.fn(async () => ({ data: { signedUrl: imageUrl } })),
    createSignedUrls: vi.fn(async () => ({
      data: [{ path, signedUrl: imageUrl }]
    })),
    download: vi.fn()
  }
  return {
    db: { storage: { from: () => bucket } } as unknown as CatalogDb,
    bucket
  }
}

beforeEach(() => vi.resetAllMocks())

describe('Admin Email Library references', () => {
  it('refuses a deleted reference before reading workspace data or storage', async () => {
    mock.byId.mockResolvedValue({
      ...image,
      deleted_at: '2026-12-26T05:00:00Z'
    })
    const { db, bucket } = services()
    expect(await readCatalogReference(db, 'tenant', id)).toBeNull()
    expect(mock.workspace).not.toHaveBeenCalled()
    expect(bucket.download).not.toHaveBeenCalled()
  })
  it('projects the existing catalogue and signs only the visible preview', async () => {
    const { db, bucket } = services()
    mock.byIndustry.mockResolvedValue([
      image,
      { ...image, id: 'pending', labels: null },
      {
        ...image,
        id: 'pdf',
        title: 'Fall routine.pdf',
        preview_path: null,
        source_data: { name: 'Fall routine.pdf' }
      }
    ])
    const gallery = await readCatalogNiche(db, 'skincare')
    expect(mock.byIndustry).toHaveBeenCalledWith(db, 'skincare')
    expect(gallery.items.map((item) => item.id)).toEqual([id, 'pdf'])
    expect(gallery.items[1]?.catalog?.canUseDesign).toBe(false)
    expect(gallery.items[0]).toMatchObject({
      from: 'Example Skincare',
      source: 'catalog',
      format: 'design',
      title: 'Autumn routine'
    })
    expect(gallery.items[0]).not.toHaveProperty('source_path')
    expect(bucket.createSignedUrls).not.toHaveBeenCalled()
    const [visible] = await gallery.hydrate(gallery.items.slice(0, 1))
    expect(visible?.screenshot?.url).toBe(imageUrl)
    expect(bucket.createSignedUrls).toHaveBeenCalledWith([path], 3600)
    expect(bucket.download).not.toHaveBeenCalled()
  })

  it('checks the current workspace before serving the exact reference', async () => {
    const { db, bucket } = services()
    mock.byId.mockResolvedValue(image)
    mock.workspace
      .mockResolvedValueOnce({ industry: 'pet', live: true })
      .mockResolvedValueOnce({ industry: 'skincare', live: false })
      .mockResolvedValueOnce({ industry: 'skincare', live: true })
    expect(await readCatalogReference(db, 'tenant', id)).toBeNull()
    expect(await readCatalogReference(db, 'tenant', id)).toBeNull()
    expect(bucket.createSignedUrl).not.toHaveBeenCalled()
    const allowed = await readCatalogReference(db, 'tenant', id)
    expect(allowed).toMatchObject({
      id,
      catalogImagePath: path,
      captureId: null
    })
    expect(allowed?.html).toContain(imageUrl)
    expect(bucket.createSignedUrl).toHaveBeenCalledWith(path, 3600)
  })

  it('PACK-001: opens a design pack’s email to every live store, whatever its niche', async () => {
    const { db } = services()
    mock.byId.mockResolvedValue(image)
    mock.inPack.mockResolvedValue(true)
    mock.workspace.mockResolvedValueOnce({ industry: 'pet', live: true })
    expect(await readCatalogReference(db, 'tenant', id)).toMatchObject({ id })
    mock.workspace.mockResolvedValueOnce({ industry: 'other', live: true })
    expect(await readCatalogReference(db, 'tenant', id)).toMatchObject({ id })
    // Never a sample store, and never another niche’s email outside a pack.
    mock.workspace.mockResolvedValueOnce({ industry: 'pet', live: false })
    expect(await readCatalogReference(db, 'tenant', id)).toBeNull()
    mock.inPack.mockResolvedValue(false)
    mock.workspace.mockResolvedValueOnce({ industry: 'pet', live: true })
    expect(await readCatalogReference(db, 'tenant', id)).toBeNull()
  })
})
