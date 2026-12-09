import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  context: vi.fn(),
  mode: vi.fn(),
  connection: vi.fn(),
  key: vi.fn(),
  get: vi.fn(),
  query: vi.fn()
}))
vi.mock('@/features/auth/application/request-context', () => ({
  requireRequestContext: mocks.context
}))
vi.mock('@/features/klaviyo/connections/live-klaviyo', () => ({
  klaviyoMode: () => 'live',
  revisionOk: () => true
}))
vi.mock('@/lib/env/server', () => ({
  getServerEnvironment: () => ({ ADAPTER_MODE: mocks.mode() })
}))
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    from: () => ({
      select: () => {
        const query = {
          eq: (...filters: string[]) => {
            mocks.query(...filters)
            return query
          },
          maybeSingle: mocks.connection
        }
        return query
      }
    })
  })
}))
vi.mock('@/lib/supabase/service', () => ({
  createServiceClient: () => ({ rpc: mocks.key })
}))
vi.mock('@/lib/providers/klaviyo/client', () => ({
  klaviyoClient: () => ({ get: mocks.get })
}))

import { readBillingCount } from './read-billing-count'

beforeEach(() => {
  vi.resetAllMocks()
  mocks.context.mockResolvedValue({
    tenantRole: 'owner',
    tenantId: 'workspace-a'
  })
  mocks.mode.mockReturnValue('real')
  mocks.connection.mockResolvedValue({
    data: { mode: 'live', status: 'connected' }
  })
  mocks.key.mockResolvedValue({ data: 'test-key' })
  mocks.get.mockResolvedValue({
    data: {
      type: 'billing-usage',
      id: 'active_profiles',
      attributes: { unit: 'profiles', usage_used: 8000 }
    }
  })
})

describe('Home Klaviyo billing usage', () => {
  it('only returns the current tenant’s active profile count', async () => {
    expect(await readBillingCount()).toBe(8000)
    expect(mocks.query).toHaveBeenCalledWith('tenant_id', 'workspace-a')
    expect(mocks.key).toHaveBeenCalledWith('klaviyo_api_key', {
      t: 'workspace-a'
    })
    expect(mocks.get).toHaveBeenCalledWith(
      '/api/billing-usage/active_profiles',
      'usage:read'
    )
  })

  it('keeps staff and sample connections away from credentials', async () => {
    mocks.context.mockResolvedValueOnce({
      tenantRole: 'staff',
      tenantId: 'workspace-a'
    })
    expect(await readBillingCount()).toBeNull()
    mocks.connection.mockResolvedValueOnce({
      data: { mode: 'sample', status: 'connected' }
    })
    expect(await readBillingCount()).toBeNull()
    expect(mocks.key).not.toHaveBeenCalled()
    expect(mocks.get).not.toHaveBeenCalled()
  })

  it('falls back to manual entry if the provider denies the scope or returns an invalid metric', async () => {
    mocks.get
      .mockRejectedValueOnce(new Error('Forbidden'))
      .mockResolvedValueOnce({
        data: {
          type: 'billing-usage',
          id: 'email_sends',
          attributes: { unit: 'messages', usage_used: 10000 }
        }
      })
    expect(await readBillingCount()).toBeNull()
    expect(await readBillingCount()).toBeNull()
  })
})
