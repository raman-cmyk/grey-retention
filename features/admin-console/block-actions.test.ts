import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('next/navigation', () => ({ redirect: vi.fn() }))
vi.mock('next/headers', () => ({ cookies: async () => ({}) }))
const auth = vi.hoisted(() => ({ requireRequestContext: vi.fn() }))
const supabase = vi.hoisted(() => ({ createClient: vi.fn() }))
vi.mock('@/features/auth/application/request-context', () => ({
  ...auth,
  activeTenantCookieName: 'gr-active-tenant'
}))
vi.mock('@/lib/supabase/server', () => supabase)
vi.mock('@/lib/env/server', () => ({
  getServerEnvironment: () => ({ AUTH_MODE: 'supabase' })
}))
vi.mock('./agents', () => ({ editableAgent: () => null }))
vi.mock('./tiers', () => ({ tierModels: () => [] }))

import { fixBlock, retireBlock } from './actions'

const block = '00000000-0000-4000-8000-0000000000e1'
const shown = '2026-12-08T03:00:00.123456+00:00'
const form = (values: Record<string, string>) => {
  const data = new FormData()
  for (const [k, v] of Object.entries(values)) data.set(k, v)
  return data
}

let rpc: ReturnType<typeof vi.fn>
beforeEach(() => {
  auth.requireRequestContext.mockResolvedValue({
    kind: 'admin',
    adminRole: 'super_admin'
  })
  rpc = vi.fn(async () => ({ data: null, error: null }))
  supabase.createClient.mockResolvedValue({ rpc })
})
afterEach(() => vi.clearAllMocks())

describe('retireBlock (ADM-TEMPLATES)', () => {
  it('retires a block for every store with the reason', async () => {
    expect(
      await retireBlock(
        {},
        form({ block, retire: 'yes', reason: ' Too busy ', shown })
      )
    ).toEqual({ message: 'Retired. No store gets this block in a new email.' })
    expect(rpc).toHaveBeenCalledWith('admin_retire_block', {
      block,
      retire: true,
      why: 'Too busy',
      shown
    })
  })

  it('brings a block back without a reason', async () => {
    const answer = await retireBlock({}, form({ block, retire: 'no', shown }))
    expect(answer.message).toMatch(/Back in use/)
    expect(rpc).toHaveBeenCalledWith('admin_retire_block', {
      block,
      retire: false,
      why: null,
      shown
    })
  })

  it('needs a reason to retire, and the page’s copy of the block', async () => {
    expect(
      (
        await retireBlock(
          {},
          form({ block, retire: 'yes', reason: 'x', shown })
        )
      ).error
    ).toBe('Say why, so the next admin knows.')
    expect(
      (await retireBlock({}, form({ block, retire: 'yes', reason: 'Busy' })))
        .error
    ).toBe('Reload the page and try again.')
    expect(rpc).not.toHaveBeenCalled()
  })

  it('says when someone retired it first, or the page is old', async () => {
    rpc.mockResolvedValueOnce({
      data: null,
      error: { code: 'PT409', message: 'Block already retired' }
    })
    expect(
      (
        await retireBlock(
          {},
          form({ block, retire: 'yes', reason: 'Busy', shown })
        )
      ).error
    ).toBe('This block is already retired. Reload the page.')
    rpc.mockResolvedValueOnce({
      data: null,
      error: { code: 'PT409', message: 'Block changed elsewhere' }
    })
    expect(
      (await retireBlock({}, form({ block, retire: 'no', shown }))).error
    ).toMatch(/Reload the page/)
  })

  it('says only a super admin may', async () => {
    rpc.mockResolvedValueOnce({
      data: null,
      error: { code: '42501', message: 'Super admin required' }
    })
    expect(
      (await retireBlock({}, form({ block, retire: 'no', shown }))).error
    ).toBe('Only a super admin can do this.')
  })
})

describe('fixBlock (ADM-TEMPLATES)', () => {
  it('saves a new section type', async () => {
    expect(
      await fixBlock({}, form({ block, family: 'offer_banner', shown }))
    ).toEqual({ message: 'Saved. The block now has this section type.' })
    expect(rpc).toHaveBeenCalledWith('admin_fix_block', {
      block,
      new_family: 'offer_banner',
      shown
    })
  })

  it('refuses no section type or an unknown one before the database', async () => {
    for (const family of ['', 'poster'])
      expect((await fixBlock({}, form({ block, family, shown }))).error).toBe(
        'Choose a section type.'
      )
    expect(rpc).not.toHaveBeenCalled()
  })

  it('says when nothing changed', async () => {
    rpc.mockResolvedValueOnce({
      data: null,
      error: { code: 'PT409', message: 'Block labels unchanged' }
    })
    expect(
      (await fixBlock({}, form({ block, family: 'text', shown }))).error
    ).toBe('Nothing changed. Choose another section type.')
  })
})
