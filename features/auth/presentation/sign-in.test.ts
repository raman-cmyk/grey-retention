// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'

const signInWithPassword = vi.fn()
const createClient = vi.fn()
const rpc = vi.fn()
const resolveRequestContext = vi.fn()
const setupLanding = vi.fn()
class Redirected extends Error {
  constructor(readonly to: string) {
    super(to)
  }
}
vi.mock('server-only', () => ({}))
vi.mock('next/headers', () => ({
  headers: async () => new Headers(),
  cookies: vi.fn()
}))
vi.mock('next/navigation', () => ({
  redirect: (to: string) => {
    throw new Redirected(to)
  }
}))
vi.mock('@/lib/supabase/server', () => ({
  createClient: () => createClient()
}))
vi.mock('../application/request-context', () => ({
  activeTenantCookieName: 'active_tenant',
  resolveRequestContext: () => resolveRequestContext()
}))

vi.mock('@/features/onboarding/landing', () => ({
  setupLanding: (context: unknown) => setupLanding(context)
}))

import { signIn, signInForm } from './actions'

const idle = { status: 'idle' as const }
const form = (next?: string) => {
  const data = new FormData()
  data.set('email', 'owner@cedar.example')
  data.set('password', 'a-good-password')
  if (next !== undefined) data.set('next', next)
  return data
}
const landsOn = async (
  surface: 'client' | 'admin' | 'designer',
  data: FormData
) => {
  try {
    await signIn(surface, idle, data)
  } catch (error) {
    if (error instanceof Redirected) return error.to
    throw error
  }
  return null
}

beforeEach(() => {
  signInWithPassword.mockReset()
  signInWithPassword.mockResolvedValue({ error: null })
  rpc.mockReset()
  rpc.mockResolvedValue({ data: null, error: null })
  createClient.mockResolvedValue({ auth: { signInWithPassword }, rpc })
  resolveRequestContext.mockResolvedValue({ kind: 'client' })
  setupLanding.mockReset()
  setupLanding.mockResolvedValue('/home')
})

describe('signing in after the session ran out', () => {
  it('goes back to the page the owner was on', async () => {
    expect(await landsOn('client', form('/plan?day=2026-11-17'))).toBe(
      '/plan?day=2026-11-17'
    )
    expect(await landsOn('admin', form('/admin/clients'))).toBe(
      '/admin/clients'
    )
  })

  it('lands on the usual page without a safe page to go back to', async () => {
    expect(await landsOn('client', form())).toBe('/home')
    expect(await landsOn('client', form('https://evil.example/'))).toBe('/home')
    expect(await landsOn('client', form('/admin/clients'))).toBe('/home')
    expect(await landsOn('admin', form('/plan'))).toBe('/admin/dashboard')
    expect(await landsOn('designer', form('//evil.example'))).toBe(
      '/designer/dashboard'
    )
  })

  it('sends an owner without a workspace to onboarding first', async () => {
    resolveRequestContext.mockResolvedValue(null)
    expect(await landsOn('client', form('/plan'))).toBe('/onboarding')
  })

  it('goes nowhere when the password is wrong', async () => {
    signInWithPassword.mockResolvedValue({ error: { status: 400 } })
    expect(await landsOn('client', form('/plan'))).toBeNull()
  })

  it('lands an owner whose setup is neither finished nor done on /setup (UI-ONBe)', async () => {
    setupLanding.mockResolvedValue('/setup')
    expect(await landsOn('client', form())).toBe('/setup')
    expect(setupLanding).toHaveBeenCalledWith({ kind: 'client' })
    // A page to go back to still wins.
    expect(await landsOn('client', form('/plan'))).toBe('/plan')
    expect(await landsOn('admin', form())).toBe('/admin/dashboard')
  })

  it('accepts an open admin invite at the admin sign-in only (ADM-CONSOLE)', async () => {
    expect(await landsOn('admin', form())).toBe('/admin/dashboard')
    expect(rpc).toHaveBeenCalledWith('accept_platform_admin_invite')
    rpc.mockClear()
    await landsOn('client', form())
    await landsOn('designer', form())
    expect(rpc).not.toHaveBeenCalled()
    // A failed accept leaves the sign-in as it was.
    rpc.mockRejectedValue(new Error('offline'))
    expect(await landsOn('admin', form())).toBe('/admin/dashboard')
  })
})

it('the form says which sign in it is, and is the client’s otherwise', async () => {
  const to = async (surface: string) => {
    const data = form()
    data.set('surface', surface)
    return signInForm(idle, data).catch((error: Redirected) => error.to)
  }
  expect(await to('admin')).toBe('/admin/dashboard')
  expect(await to('nonsense')).toBe('/home')
})
