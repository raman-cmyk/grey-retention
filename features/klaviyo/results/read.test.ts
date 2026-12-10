// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
vi.mock('server-only', () => ({}))
import { listEmailResults, listSentEmailResults } from './read'

function database(error: unknown = null) {
  const filters: unknown[][] = []
  const row = {
    build_id: 'build',
    run_id: 'run',
    slot: 0,
    sample: false,
    campaign_id: 'campaign',
    planned: {},
    status: 'sent',
    changed: false,
    sent_at: '2026-12-01T10:00:00Z',
    pulls: 1,
    results: [],
    clicks: [],
    complete: true,
    final: false,
    paused: null,
    checked_at: null
  }
  const query: Record<string, unknown> = {}
  for (const method of ['select', 'eq', 'gte', 'lte', 'order', 'limit']) {
    query[method] = (...args: unknown[]) => {
      filters.push([method, ...args])
      return query
    }
  }
  query.then = (resolve: (value: unknown) => void) =>
    resolve({ data: [row], error })
  const from = vi.fn(() => query)
  return { db: { from } as unknown as SupabaseClient<Database>, filters, from }
}

describe('sent campaign reporting window', () => {
  it('scopes genuine confirmed sends before ordering and limiting by send date', async () => {
    const { db, filters, from } = database()
    const rows = await listSentEmailResults(
      db,
      'workspace',
      '2026-11-08T10:00:00Z',
      '2026-12-08T10:00:00Z',
      999
    )
    expect(from).toHaveBeenCalledWith('klaviyo_email_results')
    expect(filters).toEqual([
      ['select', '*'],
      ['eq', 'tenant_id', 'workspace'],
      ['eq', 'sample', false],
      ['eq', 'status', 'sent'],
      ['gte', 'sent_at', '2026-11-08T10:00:00Z'],
      ['lte', 'sent_at', '2026-12-08T10:00:00Z'],
      ['order', 'sent_at', { ascending: false }],
      ['order', 'build_id'],
      ['limit', 200]
    ])
    expect(rows[0]).toMatchObject({
      buildId: 'build',
      status: 'sent',
      sentAt: '2026-12-01T10:00:00Z',
      designChanged: false,
      designEvidence: false
    })
  })
  it('propagates read failure rather than reporting a successful empty period', async () => {
    const { db } = database({ message: 'unavailable' })
    await expect(
      listSentEmailResults(db, 'workspace', 'start', 'end')
    ).rejects.toEqual({ message: 'unavailable' })
  })
  it('preserves the existing all-status results reader', async () => {
    const { db, filters } = database()
    await listEmailResults(db, 'workspace', 25)
    expect(filters).toEqual([
      ['select', '*'],
      ['eq', 'tenant_id', 'workspace'],
      ['order', 'created_at', { ascending: false }],
      ['limit', 25]
    ])
  })
})
