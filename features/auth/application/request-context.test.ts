import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const jar = vi.hoisted(() => ({ get: vi.fn() }))
vi.mock('next/headers', () => ({ cookies: async () => jar }))
vi.mock('next/navigation', () => ({ redirect: vi.fn() }))
const supabase = vi.hoisted(() => ({ createClient: vi.fn() }))
vi.mock('@/lib/supabase/server', () => supabase)

import { resolveRequestContext } from './request-context'

const own = '00000000-0000-4000-8000-000000000101'
const visited = '00000000-0000-4000-8000-000000000102'
const row = {
  tenant_id: own,
  tenant_role: 'owner',
  tenant_name: 'Own Shop',
  tenant_slug: 'own-shop',
  tenant_timezone: 'UTC'
}

let rpc: ReturnType<typeof vi.fn>
beforeEach(() => {
  vi.stubEnv('AUTH_MODE', 'supabase')
  rpc = vi.fn()
  supabase.createClient.mockResolvedValue({
    auth: {
      getClaims: async () => ({ data: { claims: { sub: 'u1' } }, error: null })
    },
    rpc
  })
})

describe('opening the store (ADM-SUPPORT fallback)', () => {
  it('opens the person’s own store when the chosen one is closed to them', async () => {
    jar.get.mockReturnValue({ value: visited })
    rpc
      .mockResolvedValueOnce({ data: [], error: null })
      .mockResolvedValueOnce({ data: [row], error: null })
    const ctx = await resolveRequestContext('client')
    expect(rpc).toHaveBeenNthCalledWith(1, 'resolve_client_context', {
      requested_tenant_id: visited
    })
    expect(rpc).toHaveBeenNthCalledWith(2, 'resolve_client_context', {
      requested_tenant_id: undefined
    })
    expect(ctx).toMatchObject({ kind: 'client', tenantId: own })
  })

  it('asks once when no store was chosen, and gives nothing on an error', async () => {
    jar.get.mockReturnValue(undefined)
    rpc.mockResolvedValueOnce({ data: null, error: { code: '500' } })
    expect(await resolveRequestContext('client')).toBeNull()
    expect(rpc).toHaveBeenCalledTimes(1)
  })
})
