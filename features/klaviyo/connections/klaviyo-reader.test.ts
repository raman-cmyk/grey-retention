// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
import { klaviyoReader } from './klaviyo-reader'

const dbFor = (data: string | null = 'pk_SAMPLE0123456789abcdefghij') => ({
  rpc: vi.fn(async () => ({ data, error: null }))
})
afterEach(() => vi.unstubAllGlobals())

describe('live Klaviyo reads', () => {
  it('reads the connected account while draft writes and the write lock are off', async () => {
    const db = dbFor()
    const fetch = vi.fn(async () =>
      Response.json({ data: [], links: { next: null } })
    )
    vi.stubGlobal('fetch', fetch)
    const client = await klaviyoReader(db as never, 'tenant', {
      KLAVIYO_MODE: 'live',
      ADAPTER_MODE: 'fake',
      KLAVIYO_DRAFT_PUSH: 'off',
      KLAVIYO_WRITE_LOCK: 'locked'
    })
    await client!.get('/api/segments/', 'segments:read')
    expect(db.rpc).toHaveBeenCalledWith('klaviyo_api_key', { t: 'tenant' })
    expect(fetch).toHaveBeenCalledWith(
      expect.stringContaining('/api/segments/'),
      expect.objectContaining({ method: 'GET' })
    )
  })

  it('does not read credentials with live reads off or an unsupported revision', async () => {
    const db = dbFor()
    expect(await klaviyoReader(db as never, 'tenant', {})).toBeNull()
    await expect(
      klaviyoReader(db as never, 'tenant', {
        KLAVIYO_MODE: 'live',
        KLAVIYO_API_REVISION: 'unsupported'
      })
    ).rejects.toMatchObject({ kind: 'unavailable' })
    expect(db.rpc).not.toHaveBeenCalled()
  })

  it('does not invent a connection or ignore a failed credential read', async () => {
    expect(
      await klaviyoReader(dbFor(null) as never, 'tenant', {
        KLAVIYO_MODE: 'live'
      })
    ).toBeNull()
    const db = { rpc: async () => ({ error: { code: '42501' }, data: null }) }
    await expect(
      klaviyoReader(db as never, 'tenant', { KLAVIYO_MODE: 'live' })
    ).rejects.toMatchObject({ code: '42501' })
  })
})
