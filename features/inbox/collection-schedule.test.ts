// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
vi.mock('server-only', () => ({}))
const warn = vi.hoisted(() => vi.fn())
vi.mock('@/lib/logger', () => ({ logger: { warn } }))
import {
  ensureInboxSchedule,
  consumeInboxScheduleToken
} from './collection-schedule'

afterEach(() => vi.clearAllMocks())
describe('independent production inbox timer', () => {
  const secret = 'fixture-only-' + 'x'.repeat(40)
  function fixture() {
    const rpc = vi.fn(async () => ({ data: true, error: null }))
    return { rpc, db: { rpc } as unknown as SupabaseClient<Database> }
  }
  it('never arms a production timer from development or preview', async () => {
    const f = fixture()
    for (const VERCEL_ENV of [undefined, 'development', 'preview'])
      expect(
        await ensureInboxSchedule(f.db, { VERCEL_ENV, CRON_SECRET: secret })
      ).toBe(false)
    expect(f.rpc).not.toHaveBeenCalled()
  })
  it('arms the fixed timer without copying a server secret', async () => {
    const f = fixture()
    expect(await ensureInboxSchedule(f.db, { VERCEL_ENV: 'production' })).toBe(
      true
    )
    expect(f.rpc).toHaveBeenCalledWith('ensure_inbox_collection_schedule', {})
  })
  it('fails closed on invalid or unavailable one-use authorization', async () => {
    const f = fixture()
    expect(await consumeInboxScheduleToken(f.db, 'short')).toBe(false)
    expect(f.rpc).not.toHaveBeenCalled()
    expect(await consumeInboxScheduleToken(f.db, 'a'.repeat(64))).toBe(true)
    expect(f.rpc).toHaveBeenCalledWith('consume_inbox_collection_token', {
      token: 'a'.repeat(64)
    })
    f.rpc.mockRejectedValue(Error('private provider text'))
    expect(await consumeInboxScheduleToken(f.db, 'a'.repeat(64))).toBe(false)
  })
  it('does not block collection or expose provider details when setup is unavailable', async () => {
    const f = fixture()
    f.rpc.mockRejectedValue(Error('private ' + secret))
    expect(
      await ensureInboxSchedule(f.db, {
        VERCEL_ENV: 'production',
        CRON_SECRET: secret
      })
    ).toBe(false)
    expect(warn).toHaveBeenCalledWith('Inbox timer setup unavailable', {
      code: 'inbox_schedule_unavailable'
    })
    expect(JSON.stringify(warn.mock.calls)).not.toContain(secret)
  })
})
