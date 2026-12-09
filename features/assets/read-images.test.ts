// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
import { readOwnImages } from './read-images'
function fixture({
  rows = [{ storage_path: 'tenant-a/hash.png', filename: 'Detail.png' }],
  error = null,
  signed = [
    { signedUrl: 'https://storage.example/signed/hash.png', error: null }
  ]
}: {
  rows?: { storage_path: string; filename: string }[]
  error?: unknown
  signed?: { signedUrl: string | null; error: string | null }[]
} = {}) {
  const chain: Record<string, unknown> = {
    then: (done: (r: unknown) => unknown) => done({ data: rows, error })
  }
  for (const name of ['select', 'eq', 'order', 'limit'])
    chain[name] = vi.fn(() => chain)
  const sign = vi.fn(async () => ({ data: signed, error: null }))
  return {
    db: {
      from: vi.fn(() => chain),
      storage: { from: vi.fn(() => ({ createSignedUrls: sign })) }
    } as never,
    chain,
    sign
  }
}
describe('own image gallery', () => {
  it('scopes both metadata and signed previews to real uploads in the current tenant', async () => {
    const { db, chain, sign } = fixture()
    expect(await readOwnImages(db, 'tenant-a')).toEqual([
      { url: 'https://storage.example/signed/hash.png', alt: 'Detail.png' }
    ])
    expect(chain.eq).toHaveBeenCalledWith('tenant_id', 'tenant-a')
    expect(chain.eq).toHaveBeenCalledWith('synthetic', false)
    expect(sign).toHaveBeenCalledWith(['tenant-a/hash.png'], 3600)
  })
  it('does not ask storage for an empty gallery', async () => {
    const { db, sign } = fixture({ rows: [] })
    expect(await readOwnImages(db, 'tenant-a')).toEqual([])
    expect(sign).not.toHaveBeenCalled()
  })
  it('reports metadata or signing failures instead of inventing an empty gallery', async () => {
    await expect(
      readOwnImages(fixture({ error: { code: '42501' } }).db, 'tenant-a')
    ).rejects.toThrow()
    await expect(
      readOwnImages(
        fixture({ signed: [{ signedUrl: null, error: 'denied' }] }).db,
        'tenant-a'
      )
    ).rejects.toThrow()
  })
})
