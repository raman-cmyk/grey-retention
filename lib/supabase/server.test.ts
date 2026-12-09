import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const mocks = vi.hoisted(() => ({
  cookies: vi.fn(),
  createServerClient: vi.fn()
}))
vi.mock('next/headers', () => ({ cookies: mocks.cookies }))
vi.mock('@supabase/ssr', () => ({
  createServerClient: mocks.createServerClient
}))
import { createClient } from './server'

beforeEach(() => {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://example.supabase.co')
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'test-public-key')
  vi.clearAllMocks()
  mocks.createServerClient.mockImplementation((_url, _key, options) => ({
    options
  }))
})

describe('request-scoped Supabase client', () => {
  it('never shares a client or cookie adapter outside a React request cache', async () => {
    // React cache is deliberately inactive outside a server render. These
    // independent calls must not become a process-wide authenticated singleton.
    const first = {
      getAll: vi.fn(() => [{ name: 'session', value: 'first' }]),
      set: vi.fn()
    }
    const second = {
      getAll: vi.fn(() => [{ name: 'session', value: 'second' }]),
      set: vi.fn()
    }
    mocks.cookies.mockResolvedValueOnce(first).mockResolvedValueOnce(second)
    const [a, b] = await Promise.all([createClient(), createClient()])
    expect(a).not.toBe(b)
    expect(mocks.createServerClient).toHaveBeenCalledTimes(2)
    const firstCookies = mocks.createServerClient.mock.calls[0]![2].cookies
    const secondCookies = mocks.createServerClient.mock.calls[1]![2].cookies
    expect(firstCookies.getAll()).toEqual([{ name: 'session', value: 'first' }])
    expect(secondCookies.getAll()).toEqual([
      { name: 'session', value: 'second' }
    ])
    firstCookies.setAll([
      { name: 'session', value: 'refreshed', options: { httpOnly: true } }
    ])
    expect(first.set).toHaveBeenCalledWith('session', 'refreshed', {
      httpOnly: true
    })
    expect(second.set).not.toHaveBeenCalled()
  })

  it('leaves cookie refresh to the proxy when render cookies are read-only', async () => {
    mocks.cookies.mockResolvedValue({
      getAll: () => [],
      set: () => {
        throw new Error('read-only')
      }
    })
    await createClient()
    const adapter = mocks.createServerClient.mock.calls[0]![2].cookies
    expect(() =>
      adapter.setAll([{ name: 'session', value: 'updated', options: {} }])
    ).not.toThrow()
  })

  it('does not create a client or read request cookies without public configuration', async () => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', '')
    expect(await createClient()).toBeNull()
    expect(mocks.cookies).not.toHaveBeenCalled()
    expect(mocks.createServerClient).not.toHaveBeenCalled()
  })
})
