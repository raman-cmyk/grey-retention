// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'

// ONB-CLIENT-001: a brand new client signs up, confirms and makes a store.
const auth = { signInWithPassword: vi.fn(), signUp: vi.fn() }
const rpc = vi.fn()
const setCookie = vi.fn()
const logged = vi.hoisted(() => vi.fn())
class Redirected extends Error {
  constructor(readonly to: string) {
    super(to)
  }
}
vi.mock('server-only', () => ({}))
vi.mock('next/headers', () => ({
  headers: async () => new Headers({ origin: 'https://gros.example' }),
  cookies: async () => ({ set: setCookie })
}))
vi.mock('next/navigation', () => ({
  redirect: (to: string) => {
    throw new Redirected(to)
  }
}))
vi.mock('@/lib/logger', () => ({ logger: { error: logged } }))
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({ auth, rpc })
}))
vi.mock('../application/request-context', () => ({
  activeTenantCookieName: 'active_tenant',
  resolveRequestContext: vi.fn()
}))

import { createWorkspace, signIn, signUp } from './actions'

const idle = { status: 'idle' as const }
const email = 'new@cedar.example'
const form = (values: Record<string, string>) => {
  const data = new FormData()
  for (const [k, v] of Object.entries(values)) data.set(k, v)
  return data
}
const signup = () =>
  signUp(idle, form({ name: 'Sam', email, password: 'a-good-password' }))
const workspace = (values: Record<string, string>) =>
  createWorkspace(idle, form({ name: 'Cedar', timezone: 'UTC', ...values }))

beforeEach(() => {
  for (const f of [
    auth.signInWithPassword,
    auth.signUp,
    rpc,
    setCookie,
    logged
  ])
    f.mockReset()
})

describe('signing up', () => {
  it('says to open the link, and which address it went to', async () => {
    auth.signUp.mockResolvedValue({ data: { session: null }, error: null })
    expect(await signup()).toEqual({
      status: 'success',
      message: 'Open the link we sent you to start.',
      unconfirmed: email
    })
    // Back to the address they are on, where the code can be used.
    expect(auth.signUp.mock.calls[0][0].options.emailRedirectTo).toBe(
      'https://gros.example/auth/callback'
    )
  })

  it('goes straight on when no confirmation is asked', async () => {
    auth.signUp.mockResolvedValue({ data: { session: {} }, error: null })
    await expect(signup()).rejects.toMatchObject({ to: '/onboarding' })
  })

  it('puts a refusal on the field it is about', async () => {
    auth.signUp.mockResolvedValue({
      data: {},
      error: { code: 'weak_password' }
    })
    expect((await signup()).fieldErrors).toHaveProperty('password')
    auth.signUp.mockResolvedValue({
      data: {},
      error: { code: 'email_address_invalid' }
    })
    expect((await signup()).fieldErrors).toHaveProperty('email')
    expect(logged).not.toHaveBeenCalled()
  })

  it('logs an email that did not go out, never the address', async () => {
    auth.signUp.mockResolvedValue({
      data: {},
      error: { status: 500, code: 'unexpected_failure' }
    })
    expect((await signup()).message).toMatch(/no account was made/)
    expect(JSON.stringify(logged.mock.calls)).toContain('unexpected_failure')
    expect(JSON.stringify(logged.mock.calls)).not.toContain(email)
  })
})

it('a sign in before confirming offers the email again', async () => {
  auth.signInWithPassword.mockResolvedValue({
    error: { status: 400, code: 'email_not_confirmed' }
  })
  expect(
    await signIn('client', idle, form({ email, password: 'a-good-password' }))
  ).toMatchObject({ status: 'error', unconfirmed: email })
})

describe('making the store', () => {
  const taken = { data: null, error: { code: '23505' } }
  const made = { data: 'tenant-1', error: null }
  const slugs = () => rpc.mock.calls.map(([, args]) => args.workspace_slug)

  it('finds a free address when the suggested one is taken', async () => {
    rpc.mockResolvedValueOnce(taken).mockResolvedValueOnce(made)
    await expect(
      workspace({ slug: 'cedar', slugSuggested: '1' })
    ).rejects.toMatchObject({ to: '/setup' })
    expect(slugs()).toEqual([
      'cedar',
      expect.stringMatching(/^cedar-[0-9a-f]{8}$/)
    ])
  })

  it('works for a brand name without plain letters', async () => {
    rpc.mockResolvedValue(made)
    await expect(
      workspace({ name: '茶の店', slug: '', slugSuggested: '1' })
    ).rejects.toMatchObject({ to: '/setup' })
    expect(slugs()).toEqual(['store'])
  })

  it('asks again when an address the person typed is taken', async () => {
    rpc.mockResolvedValue(taken)
    expect((await workspace({ slug: 'cedar' })).fieldErrors).toEqual({
      slug: ['That address is already taken.']
    })
    expect(rpc).toHaveBeenCalledOnce()
  })
})
