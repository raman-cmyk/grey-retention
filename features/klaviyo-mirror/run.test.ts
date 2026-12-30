// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import {
  KlaviyoError,
  type KlaviyoClient
} from '@/lib/providers/klaviyo/client'
import {
  duePull,
  mirrorTiming,
  reportCap,
  runMirrorSchedule,
  syncOnDemand,
  syncTenant
} from './run'

type Row = Record<string, unknown>

/** A small in-memory stand-in for the few Supabase calls the mirror makes. */
function fakeDb(tables: Record<string, Row[]>) {
  const keys: Record<string, string[]> = {
    klaviyo_campaigns: ['tenant_id', 'message_id'],
    klaviyo_campaign_syncs: ['tenant_id']
  }
  function query(table: string) {
    const rows = (tables[table] ??= [])
    const filters: ((r: Row) => boolean)[] = []
    let op: 'select' | 'update' | 'delete' | 'upsert' = 'select'
    let patch: Row | Row[] = {}
    let ignore = false
    let single = false
    let returning = false
    const builder = {
      select() {
        if (op !== 'select') returning = true
        return builder
      },
      eq(k: string, v: unknown) {
        filters.push((r) => r[k] === v)
        return builder
      },
      in(k: string, v: unknown[]) {
        filters.push((r) => v.includes(r[k]))
        return builder
      },
      lt(k: string, v: string) {
        filters.push((r) => typeof r[k] === 'string' && (r[k] as string) < v)
        return builder
      },
      or(expr: string) {
        const at = /lease_until\.lt\.(.+)$/.exec(expr)![1]!
        filters.push(
          (r) => r.lease_until == null || (r.lease_until as string) < at
        )
        return builder
      },
      order: () => builder,
      limit: () => builder,
      maybeSingle() {
        single = true
        return builder
      },
      update(p: Row) {
        op = 'update'
        patch = p
        return builder
      },
      delete() {
        op = 'delete'
        return builder
      },
      upsert(p: Row | Row[], o?: { ignoreDuplicates?: boolean }) {
        op = 'upsert'
        patch = p
        ignore = !!o?.ignoreDuplicates
        return builder
      },
      then(resolve: (v: { data: unknown; error: null }) => void) {
        const match = rows.filter((r) => filters.every((f) => f(r)))
        if (op === 'select')
          return resolve({
            data: single ? (match[0] ?? null) : match,
            error: null
          })
        if (op === 'update') {
          match.forEach((r) => Object.assign(r, patch))
          return resolve({ data: returning ? match : null, error: null })
        }
        if (op === 'delete') {
          for (const r of match) rows.splice(rows.indexOf(r), 1)
          return resolve({ data: returning ? match : null, error: null })
        }
        for (const p of Array.isArray(patch) ? patch : [patch]) {
          const same = rows.find((r) =>
            keys[table]!.every((k) => r[k] === p[k])
          )
          if (same && !ignore) Object.assign(same, p)
          if (!same)
            rows.push({
              report_calls: 0,
              lease_until: null,
              pulled_at: null,
              full_at: null,
              results_at: null,
              report_day: null,
              placed_order_metric: null,
              ...p
            })
        }
        return resolve({ data: null, error: null })
      }
    }
    return builder
  }
  return {
    db: { from: query } as unknown as SupabaseClient<Database>,
    tables
  }
}

const now = Date.parse('2026-12-20T12:00:00Z')
const T = '00000000-0000-0000-0000-000000000001'

function klaviyo(byStatus: Record<string, string[]>, report?: unknown) {
  return {
    get: vi.fn(async (path: string) => {
      if (path.startsWith('/api/metrics'))
        return {
          data: [
            {
              type: 'metric',
              id: 'PO1',
              attributes: {
                name: 'Placed Order',
                integration: { name: 'Shopify' }
              }
            }
          ]
        }
      const status = /equals\(status,"([a-z]+)"\)/.exec(path)?.[1] ?? ''
      return {
        data: (byStatus[status] ?? []).map((id) => ({
          type: 'campaign-message',
          id,
          attributes: {
            definition: {
              name: id,
              status,
              send_options: {
                send_time:
                  status === 'draft' ? null : '2026-12-19T15:00:00.000Z'
              }
            },
            created: '2026-12-18T10:00:00Z'
          },
          relationships: { campaign: { data: { id: `C${id}` } } }
        }))
      }
    }),
    next: vi.fn(),
    write: vi.fn(),
    query: vi.fn(async () => report)
  } as unknown as KlaviyoClient
}
const live = (client: KlaviyoClient) => async () =>
  ({ kind: 'live', client, currency: 'USD' }) as const

describe('one workspace’s campaign pull', () => {
  it('saves every status, prunes drafts Klaviyo no longer lists, and frees the lease', async () => {
    const { db, tables } = fakeDb({
      klaviyo_campaigns: [
        {
          tenant_id: T,
          message_id: 'GONE',
          status: 'draft',
          seen_at: '2026-12-19T00:00:00.000Z'
        }
      ]
    })
    const out = await syncTenant(
      db,
      T,
      { mode: 'light', withResults: false },
      {
        sourceFor: live(klaviyo({ draft: ['D1'], sent: ['S1'] })),
        now: () => now
      }
    )
    expect(out).toMatchObject({ state: 'pulled', changed: 3, results: false })
    expect(
      tables.klaviyo_campaigns!.map((r) => [r.message_id, r.status])
    ).toEqual([
      ['D1', 'draft'],
      ['S1', 'sent']
    ])
    expect(tables.klaviyo_campaign_syncs![0]).toMatchObject({
      pulled_at: new Date(now).toISOString(),
      lease_until: null,
      state: 'ready'
    })
  })

  it('reads the looks once the pull is saved, and a failure there is no failed pull', async () => {
    const { db, tables } = fakeDb({})
    const looks = vi.fn(async () => {
      expect(tables.klaviyo_campaign_syncs![0]).toMatchObject({
        state: 'ready',
        lease_until: null
      })
      return 2
    })
    const pull = (read: typeof looks) =>
      syncTenant(
        db,
        T,
        { mode: 'light', withResults: false },
        {
          sourceFor: live(klaviyo({ sent: ['S1'] })),
          now: () => now,
          looks: read
        }
      )
    expect(await pull(looks)).toMatchObject({ state: 'pulled', changed: 3 })
    expect(
      await pull(
        vi.fn(async () => {
          throw new Error('no table yet')
        })
      )
    ).toMatchObject({ state: 'pulled', changed: 0 })
  })

  it('reads results once, within the day’s question budget', async () => {
    const report = {
      data: {
        attributes: {
          results: [
            {
              groupings: { campaign_message_id: 'S1' },
              statistics: {
                recipients: 500,
                conversions: 3,
                conversion_value: 90
              }
            }
          ]
        }
      }
    }
    const { db, tables } = fakeDb({})
    const client = klaviyo({ sent: ['S1'] }, report)
    const out = await syncTenant(
      db,
      T,
      { mode: 'full', withResults: true },
      { sourceFor: live(client), now: () => now }
    )
    expect(out).toMatchObject({ state: 'pulled', results: true })
    expect(tables.klaviyo_campaigns![0]).toMatchObject({
      message_id: 'S1',
      results: { recipients: 500, conversions: 3, conversion_value: 90 }
    })
    expect(tables.klaviyo_campaign_syncs![0]).toMatchObject({
      report_calls: 1,
      report_day: '2026-12-20',
      placed_order_metric: 'PO1',
      full_at: new Date(now).toISOString()
    })
    // A workspace that used up today's questions asks none.
    tables.klaviyo_campaign_syncs![0]!.report_calls = reportCap
    await syncTenant(
      db,
      T,
      { mode: 'light', withResults: true },
      { sourceFor: live(client), now: () => now + 60_000 }
    )
    expect(client.query).toHaveBeenCalledTimes(1)
  })

  it('never runs two pulls of one workspace at once', async () => {
    const { db } = fakeDb({
      klaviyo_campaign_syncs: [
        {
          tenant_id: T,
          report_calls: 0,
          lease_until: new Date(now + 30_000).toISOString()
        }
      ]
    })
    const client = klaviyo({})
    const out = await syncTenant(
      db,
      T,
      { mode: 'light', withResults: false },
      { sourceFor: live(client), now: () => now }
    )
    expect(out).toEqual({ state: 'busy' })
    expect(client.get).not.toHaveBeenCalled()
  })

  it('records a refused key as paused and keeps what it had', async () => {
    const { db, tables } = fakeDb({})
    const client = klaviyo({})
    ;(client.get as ReturnType<typeof vi.fn>).mockRejectedValue(
      new KlaviyoError('bad_key', { endpoint: '/api/campaign-messages' })
    )
    const out = await syncTenant(
      db,
      T,
      { mode: 'light', withResults: false },
      { sourceFor: live(client), now: () => now }
    )
    expect(out).toEqual({ state: 'failed', reason: 'bad_key' })
    expect(tables.klaviyo_campaign_syncs![0]).toMatchObject({
      state: 'paused',
      reason: 'bad_key',
      lease_until: null,
      pulled_at: null
    })
  })

  it('notes when the scheduled campaigns could not all be read', async () => {
    const { db, tables } = fakeDb({})
    const client = klaviyo({})
    const get = client.get as ReturnType<typeof vi.fn>
    const answer = get.getMockImplementation() as (
      ...args: unknown[]
    ) => unknown
    get.mockImplementation((...args: unknown[]) => {
      if (/scheduled/i.test(JSON.stringify(args)))
        throw new KlaviyoError('rejected', {
          endpoint: '/api/campaign-messages'
        })
      return answer(...args)
    })
    const out = await syncTenant(
      db,
      T,
      { mode: 'light', withResults: false },
      { sourceFor: live(client), now: () => now }
    )
    expect(out.state).toBe('pulled')
    expect(tables.klaviyo_campaign_syncs![0]).toMatchObject({
      state: 'ready',
      reason: expect.stringMatching(/^scheduled:partial,scheduled:rejected/)
    })
  })

  it('pulls nothing for a workspace not connected live', async () => {
    const { db } = fakeDb({})
    const out = await syncTenant(
      db,
      T,
      { mode: 'light', withResults: false },
      {
        sourceFor: async () => ({ kind: 'off', reason: 'klaviyo_off' }),
        now: () => now
      }
    )
    expect(out).toEqual({ state: 'off', reason: 'klaviyo_off' })
  })
})

describe('when pulls happen', () => {
  it('skips an on-demand pull right after the last one, unless asked again later', async () => {
    const pulledAt = new Date(now - 60_000).toISOString()
    const { db } = fakeDb({
      klaviyo_campaign_syncs: [
        { tenant_id: T, report_calls: 0, pulled_at: pulledAt }
      ]
    })
    const client = klaviyo({})
    const deps = { sourceFor: live(client), now: () => now }
    expect(await syncOnDemand(db, T, false, deps)).toEqual({
      state: 'fresh',
      pulledAt
    })
    // "Sync now" pulls once the last pull is 20 seconds old.
    expect(await syncOnDemand(db, T, true, deps)).toMatchObject({
      state: 'pulled'
    })
  })

  it('does a full pull daily and a light one hourly', () => {
    const at = (ms: number) => new Date(now - ms).toISOString()
    expect(duePull(null, now)).toBe('full')
    expect(
      duePull({ full_at: at(mirrorTiming.fullGapMs), pulled_at: at(1) }, now)
    ).toBe('full')
    expect(
      duePull({ full_at: at(3_600_000), pulled_at: at(51 * 60_000) }, now)
    ).toBe('light')
    expect(
      duePull({ full_at: at(3_600_000), pulled_at: at(10 * 60_000) }, now)
    ).toBeNull()
  })

  it('runs every live workspace that is due in the hourly run', async () => {
    const { db } = fakeDb({
      workspace_connections: [
        {
          tenant_id: T,
          provider: 'klaviyo',
          status: 'connected',
          mode: 'live'
        },
        {
          tenant_id: 'other',
          provider: 'klaviyo',
          status: 'connected',
          mode: 'fake'
        }
      ]
    })
    const run = await runMirrorSchedule(db, {
      sourceFor: live(
        klaviyo({ draft: ['D1'] }, { data: { attributes: { results: [] } } })
      ),
      now: () => now,
      deadline: now + 40_000
    })
    expect(run).toMatchObject({ connected: 1, full: 1, light: 0, failed: 0 })
  })
})
