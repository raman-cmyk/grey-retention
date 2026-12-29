import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
const m = vi.hoisted(() => ({ context: vi.fn(), rpc: vi.fn() }))
vi.mock('@/features/auth/application/request-context', () => ({
  requireRequestContext: m.context
}))
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({ rpc: m.rpc })
}))

import { setPhotoHidden } from './photo-actions'

const tenantId = '00000000-0000-4000-8000-000000000101'
const url = 'https://cdn.shopify.com/s/files/1/hills_800x.jpg?v=3'
const form = (values: Record<string, string>) => {
  const data = new FormData()
  for (const [key, value] of Object.entries(values)) data.append(key, value)
  return data
}

beforeEach(() => {
  m.context.mockResolvedValue({ tenantId, tenantRole: 'owner' })
  m.rpc.mockResolvedValue({ data: null, error: null })
})
afterEach(() => vi.resetAllMocks())

describe('the owner hides a photo (UI-BRAND-11)', () => {
  it('is the owner’s alone', async () => {
    m.context.mockResolvedValue({ tenantId, tenantRole: 'admin' })
    expect(await setPhotoHidden({}, form({ url, hide: 'yes' }))).toEqual({
      error: 'Only the workspace owner can change this.'
    })
    expect(m.rpc).not.toHaveBeenCalled()
  })

  it('hides by the photo’s key, so every size of it is hidden, and shows it again', async () => {
    expect(await setPhotoHidden({}, form({ url, hide: 'yes' }))).toEqual({
      message: 'Hidden. No new email or popup uses it.'
    })
    expect(m.rpc).toHaveBeenCalledWith('set_photo_hidden', {
      t: tenantId,
      key: 'cdn.shopify.com/s/files/1/hills.jpg',
      photo_url: url,
      hide: true
    })
    expect(await setPhotoHidden({}, form({ url, hide: 'no' }))).toEqual({
      message: 'Shown again. GROS can use it.'
    })
    expect(m.rpc).toHaveBeenLastCalledWith(
      'set_photo_hidden',
      expect.objectContaining({ hide: false })
    )
  })

  it('refuses anything that is not a photo address before the database', async () => {
    const made: Record<string, string>[] = [
      { url: 'http://cdn.example/a.jpg', hide: 'yes' },
      { url: 'not a url', hide: 'yes' },
      { url, hide: 'maybe' },
      {}
    ]
    for (const values of made)
      expect(await setPhotoHidden({}, form(values))).toEqual({
        error: 'Reload the page and try again.'
      })
    expect(m.rpc).not.toHaveBeenCalled()
  })

  it('says why in plain words when the database refuses', async () => {
    m.rpc.mockResolvedValue({ error: { code: '42501' } })
    expect(await setPhotoHidden({}, form({ url, hide: 'yes' }))).toEqual({
      error: 'Only the workspace owner can change this.'
    })
    m.rpc.mockResolvedValue({
      error: { code: '23514', message: 'Too many hidden photos' }
    })
    expect(
      (await setPhotoHidden({}, form({ url, hide: 'yes' }))).error
    ).toMatch(/hidden 500 photos/)
    m.rpc.mockResolvedValue({ error: { message: 'boom' } })
    expect(await setPhotoHidden({}, form({ url, hide: 'yes' }))).toEqual({
      error: 'That could not be saved. Try again.'
    })
  })
})
