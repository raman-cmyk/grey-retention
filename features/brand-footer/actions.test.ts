// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const mocks = vi.hoisted(() => ({
  context: vi.fn(),
  rpc: vi.fn(),
  socials: vi.fn(),
  redirect: vi.fn(() => {
    throw new Error('redirect')
  })
}))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('next/navigation', () => ({ redirect: mocks.redirect }))
vi.mock('@/features/auth/application/request-context', () => ({
  requireRequestContext: mocks.context
}))
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({ rpc: mocks.rpc })
}))
vi.mock('@/features/client-design/brand-kit', () => ({
  readBrandSocials: mocks.socials
}))

import { saveBrandFooter } from './actions'

const form = (fields: Record<string, string>) => {
  const data = new FormData()
  for (const [key, value] of Object.entries(fields)) data.set(key, value)
  return data
}

describe('saveBrandFooter', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.context.mockResolvedValue({ tenantId: 't1', tenantRole: 'owner' })
    mocks.rpc.mockResolvedValue({ error: null })
    mocks.socials.mockResolvedValue([])
  })

  it('saves the choice and goes on with setup', async () => {
    await expect(
      saveBrandFooter({}, form({ style: 'logo', from: 'setup' }))
    ).rejects.toThrow('redirect')
    expect(mocks.rpc.mock.calls).toEqual([
      ['set_brand_footer', { t: 't1', p_style: 'logo' }]
    ])
  })

  it('stays on the Brand page when it was changed there', async () => {
    expect(
      await saveBrandFooter({}, form({ style: 'band', from: 'brand' }))
    ).toHaveProperty('message')
    expect(mocks.redirect).not.toHaveBeenCalled()
  })

  it('needs a profile link for the social footers, and saves the one given', async () => {
    expect(
      (await saveBrandFooter({}, form({ style: 'social' }))).fields
    ).toHaveProperty('social')
    expect(mocks.rpc).not.toHaveBeenCalled()
    await saveBrandFooter(
      {},
      form({ style: 'social', social: 'instagram.com/cedarlane' })
    )
    expect(mocks.rpc.mock.calls.map(([name]) => name)).toEqual([
      'save_brand_design_social',
      'set_brand_footer'
    ])
    expect(mocks.rpc.mock.calls[0]![1]).toMatchObject({
      p_platform: 'instagram'
    })
  })

  it('refuses a link that is no profile, an unknown footer and staff', async () => {
    expect(
      await saveBrandFooter({}, form({ style: 'logo', social: 'my shop' }))
    ).toHaveProperty('fields.social')
    expect(await saveBrandFooter({}, form({ style: 'loud' }))).toHaveProperty(
      'error'
    )
    mocks.context.mockResolvedValue({ tenantId: 't1', tenantRole: 'staff' })
    expect(await saveBrandFooter({}, form({ style: 'logo' }))).toHaveProperty(
      'error'
    )
    expect(mocks.rpc).not.toHaveBeenCalled()
  })
})
