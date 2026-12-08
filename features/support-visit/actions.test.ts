import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const auth = vi.hoisted(() => ({ requireRequestContext: vi.fn() }))
const supabase = vi.hoisted(() => ({ createClient: vi.fn() }))
const env = vi.hoisted(() => ({ values: { AUTH_MODE: 'supabase' } }))
vi.mock('@/features/auth/application/request-context', () => auth)
vi.mock('@/lib/supabase/server', () => supabase)
vi.mock('@/lib/env/server', () => ({ getServerEnvironment: () => env.values }))

import { endStoreSupport } from './actions'
import { readSupportStatus } from './status'

const store = '00000000-0000-4000-8000-000000000102'
let rpc: ReturnType<typeof vi.fn>
const as = (tenantRole: string) =>
  auth.requireRequestContext.mockResolvedValue({
    kind: 'client',
    tenantId: store,
    tenantRole
  })
beforeEach(() => {
  vi.clearAllMocks()
  env.values = { AUTH_MODE: 'supabase' }
  rpc = vi.fn(async () => ({ data: 1, error: null }))
  supabase.createClient.mockResolvedValue({ rpc })
})

describe('the store ends a support visit (ADM-SUPPORT)', () => {
  it('ends the visits to the store in the session', async () => {
    as('owner')
    const r = await endStoreSupport()
    expect(auth.requireRequestContext).toHaveBeenCalledWith('client')
    expect(rpc).toHaveBeenCalledWith('end_store_support', { store })
    expect(r.message).toContain('Support visit ended')
  })

  it('refuses staff before asking the database', async () => {
    as('staff')
    expect((await endStoreSupport()).error).toBe(
      'Only the owner or a manager can end this.'
    )
    expect(rpc).not.toHaveBeenCalled()
  })

  it('says so in demo mode, with no database, and when it is refused', async () => {
    as('admin')
    env.values = { AUTH_MODE: 'demo' }
    expect((await endStoreSupport()).error).toBe('Please sign in again.')
    env.values = { AUTH_MODE: 'supabase' }
    supabase.createClient.mockResolvedValueOnce(null)
    expect((await endStoreSupport()).error).toBe('Please sign in again.')
    rpc.mockResolvedValueOnce({ data: null, error: { code: '42501' } })
    expect((await endStoreSupport()).error).toBe(
      'This could not be ended. Reload and try again.'
    )
  })
})

describe('the support bar’s read never breaks the app', () => {
  it('reads the visit state', async () => {
    rpc.mockResolvedValueOnce({
      data: {
        mine: null,
        open: [{ name: null, reason: 'Look', endsAt: '2026-12-08T10:00:00Z' }]
      },
      error: null
    })
    expect((await readSupportStatus(store))?.open).toHaveLength(1)
    expect(rpc).toHaveBeenCalledWith('support_status', { store })
  })

  it('is empty on every failure', async () => {
    supabase.createClient.mockResolvedValueOnce(null)
    expect(await readSupportStatus(store)).toBeNull()
    rpc.mockResolvedValueOnce({ data: null, error: { code: '42501' } })
    expect(await readSupportStatus(store)).toBeNull()
    rpc.mockResolvedValueOnce({ data: { odd: true }, error: null })
    expect(await readSupportStatus(store)).toBeNull()
    supabase.createClient.mockRejectedValueOnce(new Error('cookies'))
    expect(await readSupportStatus(store)).toBeNull()
    env.values = { AUTH_MODE: 'demo' }
    expect(await readSupportStatus(store)).toBeNull()
  })
})
