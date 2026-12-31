import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
const m = vi.hoisted(() => ({ role: 'owner', rpc: vi.fn() }))
vi.mock('@/features/auth/application/request-context', () => ({
  requireRequestContext: async () => ({ tenantId: 't1', tenantRole: m.role })
}))
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({ rpc: m.rpc })
}))
import { saveTone } from './actions'
import { readBrandTone } from './store'

beforeEach(() => {
  m.role = 'owner'
  m.rpc.mockReset().mockResolvedValue({ data: null, error: null })
})
afterEach(() => vi.unstubAllEnvs())

describe('saving a tone slider (UI-BRAND-12)', () => {
  it('saves one step, or takes it back', async () => {
    expect(await saveTone('energy', 4)).toEqual({})
    expect(await saveTone('energy', null)).toEqual({})
    expect(m.rpc.mock.calls).toEqual([
      ['set_brand_tone', { t: 't1', scale: 'energy', value: 4 }],
      ['set_brand_tone', { t: 't1', scale: 'energy', value: null }]
    ])
  })
  it('refuses staff and anything that is no step', async () => {
    expect((await saveTone('energy', 6)).error).toBeTruthy()
    expect((await saveTone('volume', 2)).error).toBeTruthy()
    m.role = 'staff'
    expect((await saveTone('energy', 2)).error).toMatch(/owner/)
    expect(m.rpc).not.toHaveBeenCalled()
  })
  it('says when it was not saved', async () => {
    m.rpc.mockResolvedValue({ error: { code: 'XX000' } })
    expect((await saveTone('warmth', 2)).error).toBe(
      'The tone was not saved. Try again.'
    )
  })
})

describe('reading the tone', () => {
  const read = (answer: object) => {
    const chain = {
      select: () => chain,
      eq: () => chain,
      maybeSingle: async () => answer
    }
    return readBrandTone({ from: () => chain } as never, 't1')
  }
  it('has none before he set one, and before the table is there', async () => {
    const none = { formality: null, energy: null, warmth: null }
    expect(await read({ data: null, error: null })).toEqual(none)
    expect(await read({ data: null, error: { code: '42P01' } })).toEqual(none)
  })
  it('keeps the steps and throws when it cannot be read', async () => {
    expect(
      await read({ data: { formality: 2, energy: null, warmth: 5 } })
    ).toEqual({ formality: 2, energy: null, warmth: 5 })
    await expect(read({ error: { code: '57014' } })).rejects.toBeTruthy()
  })
})
