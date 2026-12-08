import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
class Redirected extends Error {}
vi.mock('next/navigation', () => ({
  redirect: (to: string) => {
    throw new Redirected(to)
  }
}))
const jar = vi.hoisted(() => ({
  set: vi.fn(),
  delete: vi.fn(),
  get: vi.fn()
}))
vi.mock('next/headers', () => ({ cookies: async () => jar }))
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

import { endSupport, startSupport } from './actions'

const store = '00000000-0000-4000-8000-000000000102'
const form = (values: Record<string, string>) => {
  const data = new FormData()
  for (const [k, v] of Object.entries(values)) data.set(k, v)
  return data
}

let rpc: ReturnType<typeof vi.fn>
beforeEach(() => {
  auth.requireRequestContext.mockResolvedValue({
    kind: 'admin',
    adminRole: 'admin'
  })
  rpc = vi.fn(async () => ({
    data: new Date(Date.now() + 4 * 60 * 60 * 1000).toISOString(),
    error: null
  }))
  supabase.createClient.mockResolvedValue({ rpc })
})
afterEach(() => vi.clearAllMocks())

describe('support visits (ADM-SUPPORT)', () => {
  it('opens the store for the chosen hours and switches the app to it', async () => {
    await expect(
      startSupport(
        {},
        form({ store, hours: '4', reason: '  Check the drafts  ' })
      )
    ).rejects.toThrow('/home')
    expect(rpc).toHaveBeenCalledWith('admin_start_support', {
      store,
      hours: 4,
      reason: 'Check the drafts'
    })
    expect(jar.set).toHaveBeenCalledWith(
      'gr-active-tenant',
      store,
      expect.objectContaining({ httpOnly: true, path: '/' })
    )
  })

  it('refuses a visit it cannot start before asking the database', async () => {
    for (const values of [
      { store, hours: '2', reason: 'Check the drafts' },
      { store, hours: '1', reason: 'no' },
      { store: 'x', hours: '1', reason: 'Check the drafts' }
    ]) {
      expect((await startSupport({}, form(values))).error).toBeTruthy()
    }
    expect(rpc).not.toHaveBeenCalled()
    expect(jar.set).not.toHaveBeenCalled()
  })

  it('keeps the app where it was when the store is paused', async () => {
    rpc.mockResolvedValue({
      data: null,
      error: { code: 'PT409', message: 'Store unavailable' }
    })
    expect(
      (await startSupport({}, form({ store, hours: '1', reason: 'Look' })))
        .error
    ).toBe('This store is paused or gone. Reopen it before you visit.')
    expect(jar.set).not.toHaveBeenCalled()
  })

  it('ends the visit, leaves the store and goes back to its admin page', async () => {
    jar.get.mockReturnValue({ value: store })
    await expect(endSupport({}, form({ store }))).rejects.toThrow(
      `/admin/clients/${store}`
    )
    expect(rpc).toHaveBeenCalledWith('admin_end_support', { store })
    expect(jar.delete).toHaveBeenCalledWith('gr-active-tenant')
  })

  it('leaves the cookie alone when ending fails, or names another store', async () => {
    expect((await endSupport({}, form({ store: 'x' }))).error).toBeTruthy()
    expect(rpc).not.toHaveBeenCalled()
    rpc.mockResolvedValueOnce({ data: null, error: { code: '42501' } })
    expect((await endSupport({}, form({ store }))).error).toBeTruthy()
    expect(jar.delete).not.toHaveBeenCalled()
    jar.get.mockReturnValue({ value: '00000000-0000-4000-8000-000000000101' })
    await expect(endSupport({}, form({ store }))).rejects.toThrow(
      `/admin/clients/${store}`
    )
    expect(jar.delete).not.toHaveBeenCalled()
  })

  it('keeps the cookie as long as the visit', async () => {
    rpc.mockResolvedValueOnce({
      data: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
      error: null
    })
    await expect(
      startSupport({}, form({ store, hours: '1', reason: 'Look' }))
    ).rejects.toThrow('/home')
    const maxAge = jar.set.mock.calls[0]?.[2]?.maxAge
    expect(maxAge).toBeGreaterThan(29 * 60)
    expect(maxAge).toBeLessThanOrEqual(30 * 60)
  })

  it('checks the admin session first', async () => {
    auth.requireRequestContext.mockRejectedValue(new Redirected('/admin/login'))
    await expect(
      startSupport({}, form({ store, hours: '1', reason: 'Look' }))
    ).rejects.toBeInstanceOf(Redirected)
    expect(rpc).not.toHaveBeenCalled()
  })
})
