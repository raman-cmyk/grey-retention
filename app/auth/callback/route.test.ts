// @vitest-environment node
import { NextRequest } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { exchange, rpc } = vi.hoisted(() => ({
  exchange: vi.fn(),
  rpc: vi.fn()
}))
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { exchangeCodeForSession: exchange },
    rpc
  })
}))
vi.mock('@/features/auth/application/request-context', () => ({
  resolveRequestContext: async () => null
}))
vi.mock('@/features/onboarding/landing', () => ({ setupLanding: vi.fn() }))

import { GET } from './route'

const open = async (query: string, cookie = '') => {
  const answer = await GET(
    new NextRequest(`https://gros.example/auth/callback${query}`, {
      headers: cookie ? { cookie } : {}
    })
  )
  return {
    to: new URL(answer.headers.get('location')!).pathname,
    cookie: answer.headers.get('set-cookie')
  }
}

beforeEach(() => {
  exchange.mockResolvedValue({ error: null })
  rpc.mockResolvedValue({ data: [] })
})

describe('an email link (ONB-CLIENT-001)', () => {
  it('takes a new person on to make their store', async () => {
    expect((await open('?code=a')).to).toBe('/onboarding')
  })

  it('takes a person resetting to the new password, also without the page asked for', async () => {
    expect((await open('?code=a&next=/reset-password')).to).toBe(
      '/reset-password'
    )
    const back = await open('?code=a', 'gros_reset=1')
    expect(back.to).toBe('/reset-password')
    expect(back.cookie).toMatch(/gros_reset=;.*Path=\/auth\/callback/)
  })

  it('sends a used or old link to sign in', async () => {
    expect((await open('?error_code=otp_expired')).to).toBe('/login')
    exchange.mockResolvedValue({ error: { status: 400 } })
    expect((await open('?code=a', 'gros_reset=1')).to).toBe('/login')
  })
})
