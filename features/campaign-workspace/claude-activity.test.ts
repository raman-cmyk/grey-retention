// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ClientRequestContext } from '@/features/auth/domain/types'
import { campaignClaudeActivity } from './claude-activity'

const { service } = vi.hoisted(() => ({ service: vi.fn() }))
vi.mock('server-only', () => ({}))
vi.mock('@/lib/supabase/service', () => ({ createServiceClient: service }))

const context: ClientRequestContext = {
  kind: 'client',
  tenantRole: 'owner',
  userId: 'fixture-owner',
  tenantId: 'fixture-tenant',
  tenantName: 'Fixture',
  tenantSlug: 'fixture',
  timezone: 'UTC'
}

afterEach(() => {
  vi.resetAllMocks()
  vi.unstubAllEnvs()
  vi.useRealTimers()
})

describe('Campaigns Claude activity', () => {
  it('does not read a credential for another member or a demo workspace', async () => {
    await expect(
      campaignClaudeActivity({ ...context, tenantRole: 'staff' })
    ).resolves.toBeUndefined()
    vi.stubEnv('AUTH_MODE', 'demo')
    await expect(campaignClaudeActivity(context)).resolves.toEqual({
      label: 'Your Claude · Set up',
      fresh: false
    })
    expect(service).not.toHaveBeenCalled()
  })

  it('reads only the current owner’s unexpired connection and marks old checks', async () => {
    vi.stubEnv('AUTH_MODE', undefined)
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-18T15:00:00Z'))
    const query = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      is: vi.fn().mockReturnThis(),
      gt: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      limit: vi.fn().mockReturnThis(),
      maybeSingle: vi
        .fn()
        .mockResolvedValueOnce({
          data: { last_seen_at: '2026-12-18T13:00:00Z' },
          error: null
        })
        .mockResolvedValueOnce({
          data: { last_seen_at: '2026-12-17T15:00:00Z' },
          error: null
        })
        .mockResolvedValueOnce({ data: null, error: { code: 'unavailable' } })
    }
    const from = vi.fn().mockReturnValue(query)
    service.mockReturnValue({ from })
    await expect(campaignClaudeActivity(context)).resolves.toEqual({
      label: 'Your Claude · checked 2 h ago',
      fresh: true
    })
    await expect(campaignClaudeActivity(context)).resolves.toEqual({
      label: 'Your Claude · checked 1 d ago',
      fresh: false
    })
    await expect(campaignClaudeActivity(context)).resolves.toEqual({
      label: 'Your Claude · Status unavailable',
      fresh: false
    })
    expect(from).toHaveBeenCalledWith('client_design_credentials')
    expect(query.select).toHaveBeenCalledWith('last_seen_at')
    expect(query.eq).toHaveBeenCalledWith('tenant_id', context.tenantId)
    expect(query.eq).toHaveBeenCalledWith('actor_id', context.userId)
    expect(query.is).toHaveBeenCalledWith('revoked_at', null)
    expect(query.gt).toHaveBeenCalledWith(
      'refresh_expires',
      '2026-12-18T15:00:00.000Z'
    )
  })
})
