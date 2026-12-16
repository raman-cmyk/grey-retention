// @vitest-environment node
import { describe, it, expect, vi } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
vi.mock('server-only', () => ({}))
const access = vi.hoisted(() => vi.fn(async () => ({})))
vi.mock('./prepare', () => ({ workerBrandContext: access }))
import { storeNativeArtwork } from './artwork-storage'
const id = '11111111-1111-4111-8111-111111111111',
  other = '22222222-2222-4222-8222-222222222222'
function fixture(patch: Record<string, unknown> = {}) {
  const job = {
    id,
    tenant_id: other,
    actor_id: id,
    consumer_kind: 'reference_campaign',
    consumer_id: id,
    consumer_revision: 1,
    request: {},
    state: 'leased',
    result: null,
    error: null,
    lease_token: id,
    lease_until: new Date(Date.now() + 60000).toISOString(),
    ...patch
  }
  const upload = vi.fn(async () => ({ error: null })),
    sign = vi.fn(async () => ({
      data: { signedUrl: 'https://storage.example/signed' },
      error: null
    }))
  const q = {
    select: () => q,
    eq: () => q,
    maybeSingle: async () => ({ data: job, error: null })
  }
  const db = {
    from: () => q,
    storage: { from: () => ({ upload, createSignedUrl: sign }) }
  } as unknown as SupabaseClient<Database>
  const bytes = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jZxkAAAAASUVORK5CYII=',
    'base64'
  )
  return {
    db,
    upload,
    sign,
    input: {
      job: id,
      lease: id,
      nodeId: '1:2',
      mediaType: 'image/png',
      base64: bytes.toString('base64')
    }
  }
}
describe('leased private native artwork storage', () => {
  it('uses the leased tenant and content digest rather than caller-controlled paths', async () => {
    const f = fixture(),
      result = await storeNativeArtwork(f.db, f.input)
    expect(result.path).toMatch(
      new RegExp('^' + other + '/' + id + '/artwork/1-2-[a-f0-9]{64}\\.png$')
    )
    expect(f.sign).toHaveBeenCalledWith(result.path, 31536000)
    expect(access).toHaveBeenCalledWith(f.db, other, id)
  })
  it.each([
    { state: 'ready' },
    { lease_token: other },
    { lease_until: new Date(0).toISOString() }
  ])(
    'refuses stale or completed claims before storage writes',
    async (patch) => {
      const f = fixture(patch)
      await expect(storeNativeArtwork(f.db, f.input)).rejects.toThrow(
        'lease changed'
      )
      expect(f.upload).not.toHaveBeenCalled()
    }
  )
  it('refuses MIME/signature mismatches and arbitrary storage paths', async () => {
    const f = fixture()
    await expect(
      storeNativeArtwork(f.db, { ...f.input, mediaType: 'image/jpeg' })
    ).rejects.toThrow('Invalid artwork')
    await expect(
      storeNativeArtwork(f.db, { ...f.input, path: 'other/private.png' })
    ).rejects.toThrow()
    expect(f.upload).not.toHaveBeenCalled()
  })
})
