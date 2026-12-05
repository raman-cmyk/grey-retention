// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const cache = vi.hoisted(() => ({ revalidatePath: vi.fn() }))
vi.mock('next/cache', () => cache)
const auth = vi.hoisted(() => ({ requireRequestContext: vi.fn() }))
const supabase = vi.hoisted(() => ({ createClient: vi.fn() }))
vi.mock('@/features/auth/application/request-context', () => auth)
vi.mock('@/lib/supabase/server', () => supabase)

import { onboardingAction } from './actions'

const tenant = '00000000-0000-4000-8000-000000000101'
const form = (values: Record<string, string>) => {
  const data = new FormData()
  for (const [k, v] of Object.entries(values)) data.set(k, v)
  return data
}

let rpc: ReturnType<typeof vi.fn>
beforeEach(() => {
  vi.stubEnv('AUTH_MODE', 'supabase')
  auth.requireRequestContext.mockResolvedValue({
    tenantId: tenant,
    tenantRole: 'owner',
    tenantName: 'Cedar Lane workspace'
  })
  rpc = vi.fn(async () => ({ data: 1, error: null }))
  supabase.createClient.mockResolvedValue({ rpc })
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.clearAllMocks()
})

describe('onboardingAction on Brand and Brand assets (UI-BRAND)', () => {
  it('lets only the owner approve the kit, set stock and correct assets', async () => {
    for (const role of ['staff', 'manager', 'admin']) {
      auth.requireRequestContext.mockResolvedValue({
        tenantId: tenant,
        tenantRole: role
      })
      for (const values of [
        { kind: 'kit_approve', revision: '2' },
        { kind: 'stock', product: tenant, stock: '3' }
      ] as Record<string, string>[])
        expect(
          (await onboardingAction({}, form(values))).error,
          `${role} ${values.kind}`
        ).toMatch(/^Only the active owner/)
    }
    expect(supabase.createClient).not.toHaveBeenCalled()
    expect(rpc).not.toHaveBeenCalled()
  })

  it('no longer takes the old sample commands', async () => {
    for (const values of [
      { kind: 'run' },
      { kind: 'queue', job: 'assets.classify', sourceText: '' },
      { kind: 'connection', provider: 'drive', status: 'connected' }
    ] as Record<string, string>[])
      expect((await onboardingAction({}, form(values))).error).toBeTruthy()
    expect(rpc).not.toHaveBeenCalled()
  })

  it('approves exactly the kit version shown and refreshes the new pages', async () => {
    await onboardingAction({}, form({ kind: 'kit_approve', revision: '3' }))
    expect(rpc).toHaveBeenCalledWith('approve_brand_kit', {
      t: tenant,
      expected_revision: 3
    })
    const paths = cache.revalidatePath.mock.calls.map((c) => c[0])
    // UI-BRAND-2: Brand is a main page, Brand assets under it.
    expect(paths).toEqual(expect.arrayContaining(['/brand', '/brand/assets']))
    expect(paths).not.toContain('/settings/brand')
    expect(paths).not.toContain('/settings/assets')
    expect(paths).not.toContain('/assets')
  })
})
