// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  client: vi.fn(),
  catalog: vi.fn(),
  rpc: vi.fn(),
  current: vi.fn(),
  enabled: vi.fn(() => true),
  revalidate: vi.fn()
}))
vi.mock('@/features/auth/application/request-context', () => ({
  requireRequestContext: mocks.auth
}))
vi.mock('@/lib/supabase/server', () => ({ createClient: mocks.client }))
vi.mock('next/cache', () => ({ revalidatePath: mocks.revalidate }))
vi.mock('../observer-sheet', () => ({
  observerEnabled: mocks.enabled,
  observerSelection: () => ({ readCatalog: mocks.catalog })
}))
import { saveCuratedNiche } from './curated-actions'

const form = (niche = 'apparel') => {
  const f = new FormData()
  f.set('brand', 'b1')
  f.set('niche', niche)
  return f
}
beforeEach(() => {
  mocks.auth.mockResolvedValue({ kind: 'admin' })
  mocks.enabled.mockReturnValue(true)
  mocks.catalog.mockResolvedValue({
    brands: [{ id: 'b1', domain: 'northwind.com' }],
    emails: []
  })
  mocks.rpc.mockResolvedValue({ data: 'capture', error: null })
  mocks.current.mockResolvedValue({ data: null, error: null })
  const chain = {
    select: () => chain,
    eq: () => chain,
    maybeSingle: mocks.current
  }
  mocks.client.mockResolvedValue({ from: () => chain, rpc: mocks.rpc })
})
afterEach(() => vi.clearAllMocks())
describe('save curated niche', () => {
  it('creates a niche for an approved brand with no first email, with the worker’s stable alias', async () => {
    expect(await saveCuratedNiche({}, form())).toEqual({
      message: 'Niche saved.'
    })
    expect(mocks.rpc).toHaveBeenCalledWith(
      'admin_save_inbox_brand',
      expect.objectContaining({
        brand_domain: 'northwind.com',
        alias: expect.stringMatching(/^observer-[a-f0-9]{24}$/),
        name: 'northwind.com',
        brand_niche: 'apparel'
      })
    )
    expect(mocks.revalidate).toHaveBeenCalledWith('/admin/inbox')
    expect(mocks.revalidate).toHaveBeenCalledWith('/inspiration')
  })
  it('preserves an existing brand’s alias and name when changing only its niche', async () => {
    mocks.current.mockResolvedValue({
      data: {
        alias_slug: 'original-alias',
        brand_name: 'Northwind',
        synthetic: false
      },
      error: null
    })
    await saveCuratedNiche({}, form('outdoor'))
    expect(mocks.rpc).toHaveBeenCalledWith('admin_save_inbox_brand', {
      brand_domain: 'northwind.com',
      alias: 'original-alias',
      name: 'Northwind',
      brand_niche: 'outdoor'
    })
  })
  it('rechecks approval and fails closed when it was withdrawn or the Sheet is unavailable', async () => {
    mocks.catalog.mockResolvedValueOnce({ brands: [], emails: [] })
    expect(await saveCuratedNiche({}, form())).toHaveProperty('error')
    expect(mocks.rpc).not.toHaveBeenCalled()
    mocks.catalog.mockRejectedValueOnce(Error('provider secret'))
    expect(await saveCuratedNiche({}, form())).toEqual({
      error: 'The Sheet could not be checked. Try again in a moment.'
    })
    expect(mocks.rpc).not.toHaveBeenCalled()
  })
  it('requires an admin before reading or writing and rejects arbitrary niche values', async () => {
    mocks.auth.mockRejectedValueOnce(Error('forbidden'))
    await expect(saveCuratedNiche({}, form())).rejects.toThrow('forbidden')
    expect(mocks.client).not.toHaveBeenCalled()
    expect(await saveCuratedNiche({}, form('invented'))).toHaveProperty('error')
    expect(mocks.rpc).not.toHaveBeenCalled()
  })
  it('reports database failures and disconnected mode without success or invalidation', async () => {
    mocks.rpc.mockResolvedValueOnce({ error: { code: '42501' } })
    expect(await saveCuratedNiche({}, form())).toHaveProperty('error')
    expect(mocks.revalidate).not.toHaveBeenCalled()
    mocks.enabled.mockReturnValueOnce(false)
    expect(await saveCuratedNiche({}, form())).toHaveProperty('error')
  })
})
