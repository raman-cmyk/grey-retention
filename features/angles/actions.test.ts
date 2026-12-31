import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
const m = vi.hoisted(() => ({ role: 'owner', rpc: vi.fn() }))
vi.mock('@/features/auth/application/request-context', () => ({
  requireRequestContext: async () => ({ tenantId: 't1', tenantRole: m.role })
}))
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({ rpc: m.rpc })
}))
import { addOwnAngle } from './actions'

beforeEach(() => {
  m.role = 'owner'
  m.rpc.mockReset().mockResolvedValue({ data: 'a1', error: null })
})
const add = (words: string, niche = '') => {
  const form = new FormData()
  form.set('words', words)
  form.set('niche', niche)
  return addOwnAngle({}, form)
}

describe('his own angle (UI-BRAND-12)', () => {
  it('is saved in his words', async () => {
    expect(await add('  Made to last for years ')).toEqual({
      message: 'Added.'
    })
    expect(m.rpc).toHaveBeenCalledWith(
      'add_own_angle',
      expect.objectContaining({
        t: 't1',
        own_words: 'Made to last for years',
        own_niche: null
      })
    )
  })
  it('refuses staff and words that are no angle', async () => {
    expect((await add('')).error).toBeTruthy()
    m.role = 'staff'
    expect((await add('Made to last for years')).error).toBeTruthy()
    expect(m.rpc).not.toHaveBeenCalled()
  })
  it.each([
    ['angle_limit', /already approved 6 angles/],
    ['angle_known', /already approved this angle/],
    ['', /not saved/]
  ])('says why not: %s', async (details, words) => {
    m.rpc.mockResolvedValue({ error: { code: 'PT409', details } })
    expect((await add('Made to last for years')).error).toMatch(words)
  })
})
