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

import { setProductChoice } from './product-actions'

const tenantId = '00000000-0000-4000-8000-000000000101'
const product = '00000000-0000-4000-8000-00000000c001'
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

describe('the owner’s choice for a product (UI-BRAND-9)', () => {
  it('is the owner’s alone', async () => {
    m.context.mockResolvedValue({ tenantId, tenantRole: 'staff' })
    expect(
      await setProductChoice({}, form({ product, choice: 'hide' }))
    ).toEqual({ error: 'Only the workspace owner can change this.' })
    expect(m.rpc).not.toHaveBeenCalled()
  })

  it('saves hide, first and none for his own workspace', async () => {
    expect(
      await setProductChoice({}, form({ product, choice: 'hide' }))
    ).toEqual({ message: 'Hidden. No new email shows it.' })
    expect(m.rpc).toHaveBeenCalledWith('set_product_choice', {
      t: tenantId,
      product,
      choice: 'hide'
    })
    expect(
      await setProductChoice({}, form({ product, choice: 'first' }))
    ).toEqual({ message: 'Pushed first. New emails lead with it.' })
    expect(
      await setProductChoice({}, form({ product, choice: 'none' }))
    ).toEqual({ message: 'Back to normal. Emails pick it by its sales.' })
  })

  it('refuses a made-up product or choice before the database', async () => {
    const made: Record<string, string>[] = [
      { product: 'nope', choice: 'hide' },
      { product, choice: 'delete' },
      {}
    ]
    for (const values of made)
      expect(await setProductChoice({}, form(values))).toEqual({
        error: 'Reload the page and try again.'
      })
    expect(m.rpc).not.toHaveBeenCalled()
  })

  it('says why in plain words when the database refuses', async () => {
    m.rpc.mockResolvedValue({ error: { code: '42501' } })
    expect(
      await setProductChoice({}, form({ product, choice: 'hide' }))
    ).toEqual({ error: 'Only the workspace owner can change this.' })
    m.rpc.mockResolvedValue({ error: { code: 'P0002' } })
    expect(
      (await setProductChoice({}, form({ product, choice: 'hide' }))).error
    ).toMatch(/no longer in your store/)
    m.rpc.mockResolvedValue({
      error: {
        code: '23514',
        message: 'This product cannot be shown in emails'
      }
    })
    expect(
      (await setProductChoice({}, form({ product, choice: 'first' }))).error
    ).toMatch(/cannot go first/)
    m.rpc.mockResolvedValue({ error: { message: 'boom' } })
    expect(
      await setProductChoice({}, form({ product, choice: 'hide' }))
    ).toEqual({ error: 'That could not be saved. Try again.' })
  })
})
