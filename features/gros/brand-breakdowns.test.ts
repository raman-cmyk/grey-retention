// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import { followedBrandBreakdowns } from './reference-choices'

const tenant = '00000000-0000-4000-8000-000000000101'
const points = [
  'cadence',
  'offers',
  'angles',
  'design',
  'repeats',
  'takeaway'
].map((topic) => ({ topic, text: `About ${topic} here.` }))

/** A read-only fake: each table answers with its rows, and records filters. */
function fakeDb(tables: Record<string, { data: unknown; error: unknown }>) {
  const calls: [string, string, unknown][] = []
  const db = {
    from(table: string) {
      const builder = {
        select: () => builder,
        order: () => builder,
        limit: () => builder,
        eq: (column: string, value: unknown) => {
          calls.push([table, column, value])
          return builder
        },
        in: (column: string, value: unknown) => {
          calls.push([table, column, value])
          return builder
        },
        then: (resolve: (v: unknown) => unknown) => resolve(tables[table])
      }
      return builder
    }
  }
  return { db: db as unknown as SupabaseClient<Database>, calls }
}

describe('followed brand breakdowns for Ask GROS (INS-BRK-001)', () => {
  it('lists each followed brand with its stored breakdown, or none yet', async () => {
    const { db, calls } = fakeDb({
      competitor_subscriptions: {
        data: [
          {
            capture_id: 'c1',
            label: 'Northwind',
            competitor_captures: { domain: 'northwind.example' }
          },
          {
            capture_id: 'c2',
            label: '',
            competitor_captures: { domain: 'quiet.test' }
          }
        ],
        error: null
      },
      competitor_breakdowns: {
        data: [
          {
            capture_id: 'c1',
            breakdown: { version: 1, headline: 'A steady sender.', points },
            source: 'ai',
            emails_read: 14,
            window_days: 30,
            written_at: '2026-12-07T10:00:00Z'
          }
        ],
        error: null
      }
    })
    const got = await followedBrandBreakdowns(db, tenant)
    expect(got.error).toBeNull()
    expect(got.data).toEqual([
      {
        brand: 'Northwind',
        website: 'northwind.example',
        breakdown: {
          writtenBy: 'ai',
          emailsRead: 14,
          lastDays: 30,
          writtenAt: '2026-12-07T10:00:00Z',
          headline: 'A steady sender.',
          points
        }
      },
      { brand: 'quiet.test', website: 'quiet.test', breakdown: null }
    ])
    // Only this workspace's active follows, and only their breakdowns.
    expect(calls).toEqual([
      ['competitor_subscriptions', 'tenant_id', tenant],
      ['competitor_subscriptions', 'active', true],
      ['competitor_breakdowns', 'capture_id', ['c1', 'c2']]
    ])
  })

  it('reads no breakdowns when nothing is followed, and reports a failed read', async () => {
    const none = fakeDb({
      competitor_subscriptions: { data: [], error: null }
    })
    expect(await followedBrandBreakdowns(none.db, tenant)).toEqual({
      data: [],
      error: null
    })
    expect(none.calls.some(([t]) => t === 'competitor_breakdowns')).toBe(false)
    const failed = fakeDb({
      competitor_subscriptions: {
        data: [
          {
            capture_id: 'c1',
            label: 'Northwind',
            competitor_captures: { domain: 'northwind.example' }
          }
        ],
        error: null
      },
      competitor_breakdowns: { data: null, error: { code: '42501' } }
    })
    expect((await followedBrandBreakdowns(failed.db, tenant)).data).toBeNull()
  })
})
