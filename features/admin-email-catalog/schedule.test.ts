// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
vi.mock('server-only', () => ({}))
vi.mock('@/lib/logger', () => ({ logger: { warn: vi.fn() } }))
import { consumeCatalogToken, ensureCatalogSchedule } from './schedule'

function fixture() {
  const rpc = vi.fn(async () => ({ data: true, error: null }))
  return { rpc, db: { rpc } as unknown as SupabaseClient<Database> }
}

describe('email library label timer', () => {
  it('is armed by production only and survives a failed setup', async () => {
    const f = fixture()
    for (const VERCEL_ENV of [undefined, 'development', 'preview'])
      expect(await ensureCatalogSchedule(f.db, { VERCEL_ENV })).toBe(false)
    expect(f.rpc).not.toHaveBeenCalled()
    const production = { VERCEL_ENV: 'production' }
    expect(await ensureCatalogSchedule(f.db, production)).toBe(true)
    f.rpc.mockRejectedValue(Error('unavailable'))
    expect(await ensureCatalogSchedule(f.db, production)).toBe(false)
  })

  it('accepts only a well-formed token the database confirms', async () => {
    const f = fixture()
    for (const value of [null, 'Bearer short', 'a'.repeat(64)])
      expect(await consumeCatalogToken(f.db, value)).toBe(false)
    expect(f.rpc).not.toHaveBeenCalled()
    const good = `Bearer ${'a'.repeat(64)}`
    expect(await consumeCatalogToken(f.db, good)).toBe(true)
    expect(f.rpc).toHaveBeenCalledWith('consume_catalog_label_token', {
      token: 'a'.repeat(64)
    })
    f.rpc.mockRejectedValue(Error('unavailable'))
    expect(await consumeCatalogToken(f.db, good)).toBe(false)
  })
})
