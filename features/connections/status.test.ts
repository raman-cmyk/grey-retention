// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ClientRequestContext } from '@/features/auth/domain/types'

const mocks = vi.hoisted(() => ({
  klaviyo: vi.fn(),
  sync: vi.fn(),
  mode: vi.fn(() => 'live')
}))
vi.mock('server-only', () => ({}))
vi.mock('@/features/settings/read-model', () => ({
  klaviyoState: mocks.klaviyo
}))
vi.mock('@/features/klaviyo-mirror/read', () => ({
  readMirrorSync: mocks.sync
}))
vi.mock('@/features/connections/live-klaviyo', () => ({
  klaviyoMode: mocks.mode
}))
import { readConnectionStatus } from './status'

const context: ClientRequestContext = {
  kind: 'client',
  tenantRole: 'owner',
  userId: 'fixture-owner',
  tenantId: 'fixture-tenant',
  tenantName: 'Fixture',
  tenantSlug: 'fixture',
  timezone: 'UTC'
}
const now = Date.parse('2026-12-18T15:00:00Z')
const db = {} as never

function claude(answer: { data: unknown; error: unknown }) {
  const query = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    is: vi.fn().mockReturnThis(),
    gt: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(),
    limit: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn().mockResolvedValue(answer)
  }
  const from = vi.fn(() => query)
  return { query, from, service: { from } as never }
}
const connected = { status: 'connected', mode: 'live', keyStatus: 'active' }

beforeEach(() => {
  mocks.mode.mockReturnValue('live')
  mocks.klaviyo.mockResolvedValue(connected)
  mocks.sync.mockResolvedValue({ state: 'ready', pulled_at: 'then' })
})
afterEach(() => vi.clearAllMocks())

describe('readConnectionStatus (NAV-STATUS-001)', () => {
  it('reads Klaviyo from the key and the last pull', async () => {
    const klaviyo = async () =>
      (await readConnectionStatus(context, { db, service: null, now })).klaviyo
    expect(await klaviyo()).toEqual({
      state: 'active',
      at: 'then',
      canSync: true
    })
    mocks.sync.mockResolvedValue({ state: 'failed', pulled_at: 'then' })
    expect((await klaviyo()).state).toBe('sync_failed')
    mocks.sync.mockResolvedValue({ state: 'paused', pulled_at: null })
    expect((await klaviyo()).state).toBe('refused')
    mocks.klaviyo.mockResolvedValue({ ...connected, keyStatus: 'refused' })
    expect(await klaviyo()).toEqual({
      state: 'refused',
      at: null,
      canSync: false
    })
    mocks.klaviyo.mockResolvedValue({ ...connected, status: 'none' })
    expect((await klaviyo()).state).toBe('not_connected')
    // A sample connection is not a live one.
    mocks.klaviyo.mockResolvedValue({ ...connected, mode: 'sample' })
    expect((await klaviyo()).state).toBe('not_connected')
    mocks.klaviyo.mockResolvedValue(null)
    expect((await klaviyo()).state).toBe('unknown')
    mocks.klaviyo.mockRejectedValue(new Error('down'))
    expect((await klaviyo()).state).toBe('unknown')
  })

  it.each([
    ['active', { data: { last_seen_at: '2026-12-17T17:00:00Z' }, error: null }],
    ['quiet', { data: { last_seen_at: '2026-12-17T15:00:00Z' }, error: null }],
    ['waiting', { data: { last_seen_at: null }, error: null }],
    ['not_connected', { data: null, error: null }],
    ['unknown', { data: null, error: { code: 'unavailable' } }]
  ])('says Claude is %s', async (state, answer) => {
    const { service, from, query } = claude(answer)
    const status = await readConnectionStatus(context, { db, service, now })
    expect(status.claude?.state).toBe(state)
    // Only this owner's own sign-in that has not ended.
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

  it('reads no Claude sign-in for a member who is not an owner', async () => {
    const { service, from } = claude({ data: null, error: null })
    const status = await readConnectionStatus(
      { ...context, tenantRole: 'staff' },
      { db, service, now }
    )
    expect(status.claude).toBeNull()
    expect(from).not.toHaveBeenCalled()
  })
})
