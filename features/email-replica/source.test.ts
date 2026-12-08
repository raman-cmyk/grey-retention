// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
const m = vi.hoisted(() => ({ original: vi.fn(), download: vi.fn() }))
vi.mock('@/features/campaign-workspace/reference-layout', () => ({
  readReferenceOriginal: m.original
}))
vi.mock('@/features/gros/file-store', async (original) => ({
  ...(await original<typeof import('@/features/gros/file-store')>()),
  downloadGrosFile: m.download
}))
import { readReplicaSource, sourceFromHtml } from './source'
import type { ReplicaRequest } from './contracts'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'

const id = '00000000-0000-4000-8000-000000000001'
const request: ReplicaRequest = {
  source: 'attachment',
  id,
  title: 'Reference replica',
  brief: 'Use our brand',
  plannedDate: null
}
const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
beforeEach(() => vi.clearAllMocks())
describe('complete authorized reference inputs', () => {
  it('reads the entire HTML structure and its visual assets while omitting a known tracking pixel', async () => {
    const fetch = vi.fn(async () => ({ ok: true as const, bytes: png }))
    const r = await sourceFromHtml(
      '<table width="600"><tr><td><img src="https://cdn.example/hero.png" width="600" height="500"></td></tr><tr><td>A short note</td></tr></table><img src="https://cdn.example/pixel.png" width="1" height="1">',
      { names: ['Example'], subject: 'Source' },
      { fetch }
    )
    expect(r.images).toHaveLength(1)
    expect(r.images[0]!.mediaType).toBe('image/png')
    expect(r.sections.length).toBeGreaterThan(0)
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(r.html).not.toContain('pixel.png')
    expect(r.digest).toHaveLength(64)
  })
  it('does not silently build from incomplete art or truncated markup', async () => {
    const fetch = vi.fn(async () => ({
      ok: false as const,
      failure: 'blocked' as const
    }))
    await expect(
      sourceFromHtml(
        '<table><tr><td><img src="https://127.0.0.1/private.png"></td></tr></table>',
        { names: [], subject: 'Source' },
        { fetch }
      )
    ).rejects.toThrow('reference image is unavailable')
    await expect(
      sourceFromHtml(
        '<p>' + 'x'.repeat(80001) + '</p>',
        { names: [], subject: 'Source' },
        { fetch }
      )
    ).rejects.toThrow('too large')
  })
  it('rechecks library access before reading the brand or requesting visual assets', async () => {
    m.original.mockResolvedValue(null)
    const db = { from: vi.fn() } as unknown as SupabaseClient<Database>
    await expect(
      readReplicaSource(db, 'tenant', 'chat', { ...request, source: 'library' })
    ).rejects.toThrow('unavailable to this workspace')
    expect(m.original).toHaveBeenCalledWith(
      db,
      'tenant',
      id,
      expect.any(Number)
    )
    expect(db.from).not.toHaveBeenCalled()
  })
  it('binds attachment reads to the current tenant AND conversation', async () => {
    const rpc = vi.fn(async () => ({ data: null, error: { code: '42501' } }))
    const db = { rpc } as unknown as SupabaseClient<Database>
    await expect(
      readReplicaSource(db, 'tenant-a', 'private-chat', request)
    ).rejects.toThrow('attached to this conversation')
    expect(rpc).toHaveBeenCalledWith('gros_file_for_turn', {
      t: 'tenant-a',
      chat: 'private-chat',
      file: id
    })
    expect(m.download).not.toHaveBeenCalled()
  })
})
