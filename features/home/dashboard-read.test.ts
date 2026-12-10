// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
const mocks = vi.hoisted(() => ({
  db: vi.fn(),
  allowed: vi.fn(),
  results: vi.fn(),
  currency: vi.fn()
}))
vi.mock('@/lib/supabase/server', () => ({ createClient: mocks.db }))
vi.mock('@/lib/env/server', () => ({
  getServerEnvironment: () => ({ AUTH_MODE: 'supabase' })
}))
vi.mock('@/features/competitors/inbox/observer-access', () => ({
  observerAllowed: mocks.allowed
}))
vi.mock('@/features/klaviyo/results/read', () => ({
  listSentEmailResults: mocks.results
}))
vi.mock('./read-model', () => ({ accountCurrency: mocks.currency }))
import { automationBrands, homeDashboardRead } from './dashboard-read'
import type { createClient } from '@/lib/supabase/server'
const context = {
  kind: 'client' as const,
  tenantId: 'tenant-1',
  userId: 'user-1',
  tenantRole: 'owner' as const,
  tenantName: 'Store',
  tenantSlug: 'store',
  timezone: 'Asia/Kathmandu'
}
const now = new Date('2026-12-08T10:00:00Z')
function database(failed?: string) {
  const calls: { table: string; filters: unknown[][] }[] = []
  const rows: Record<string, unknown[]> = {
    competitor_subscriptions: [
      { capture_id: 'capture-1', label: 'A followed brand' }
    ],
    competitor_captures: [{ id: 'capture-1', domain: 'brand.example' }],
    competitor_emails: [
      {
        id: 'approved',
        subject: 'Approved campaign',
        received_at: '2026-12-01T10:00:00Z',
        facts: null
      },
      { id: 'removed-by-curator', subject: 'Hidden campaign', facts: null }
    ]
  }
  const db = {
    from(table: string) {
      const entry = { table, filters: [] as unknown[][] }
      calls.push(entry)
      const q: Record<string, unknown> = {}
      for (const method of [
        'select',
        'eq',
        'in',
        'is',
        'gte',
        'lte',
        'order',
        'limit'
      ])
        q[method] = (...args: unknown[]) => {
          entry.filters.push([method, ...args])
          return q
        }
      q.then = (resolve: (v: unknown) => void) =>
        resolve({
          data: rows[table] ?? [],
          error: table === failed ? { message: 'read failed' } : null
        })
      return q
    }
  }
  return {
    db: db as unknown as NonNullable<Awaited<ReturnType<typeof createClient>>>,
    calls,
    rows
  }
}
beforeEach(() => {
  vi.resetAllMocks()
  mocks.allowed.mockImplementation(async (rows) =>
    rows.filter((r: { id: string }) => r.id !== 'removed-by-curator')
  )
  mocks.results.mockResolvedValue([])
  mocks.currency.mockResolvedValue('USD')
})
describe('Home scoped metadata', () => {
  it('reads only this workspace’s active real sources and currently permitted recent emails', async () => {
    const { db, calls } = database()
    const brands = await automationBrands(db, context.tenantId, now)
    expect(brands).toMatchObject([
      {
        id: 'capture-1',
        domain: 'brand.example',
        emails: [{ id: 'approved', angle: null }]
      }
    ])
    expect(brands[0]!.emails).toHaveLength(1)
    expect(calls[0]!.filters).toContainEqual(['eq', 'tenant_id', 'tenant-1'])
    expect(calls[0]!.filters).toContainEqual(['eq', 'active', true])
    expect(calls[1]!.filters).toContainEqual(['in', 'id', ['capture-1']])
    expect(calls[1]!.filters).toContainEqual(['eq', 'synthetic', false])
    const emails = calls[2]!
    expect(emails.filters).toContainEqual(['eq', 'capture_id', 'capture-1'])
    expect(emails.filters).toContainEqual(['eq', 'synthetic', false])
    expect(emails.filters).toContainEqual(['is', 'removed_at', null])
    expect(emails.filters).toContainEqual(['limit', 30])
    expect(emails.filters).toContainEqual([
      'lte',
      'received_at',
      now.toISOString()
    ])
    expect(JSON.stringify(calls)).not.toContain('safe_html')
  })
  it('isolates a failed curation check to its source and preserves usable references', async () => {
    const { db, rows } = database()
    rows.competitor_subscriptions.push({
      capture_id: 'capture-2',
      label: 'Second brand'
    })
    rows.competitor_captures.push({ id: 'capture-2', domain: 'second.example' })
    mocks.allowed.mockRejectedValueOnce(Error('curation unavailable'))
    const brands = await automationBrands(db, context.tenantId, now)
    expect(brands[0]).toMatchObject({
      id: 'capture-1',
      emails: [],
      unavailable: true
    })
    expect(brands[1]).toMatchObject({
      id: 'capture-2',
      emails: [{ id: 'approved' }]
    })
  })
  it('does not query any source emails when there are no subscriptions', async () => {
    const { db, calls, rows } = database()
    rows.competitor_subscriptions = []
    expect(await automationBrands(db, context.tenantId, now)).toEqual([])
    expect(calls).toHaveLength(1)
  })
  it('retains independent results on a failed source read and scopes the results call', async () => {
    const { db } = database('competitor_emails')
    mocks.db.mockResolvedValue(db)
    const view = await homeDashboardRead(context, now)
    expect(view.brands).toMatchObject([
      { id: 'capture-1', emails: [], unavailable: true }
    ])
    expect(view.performance?.campaigns).toBe(0)
    expect(mocks.results).toHaveBeenCalledWith(
      db,
      'tenant-1',
      '2026-11-08T10:00:00.000Z',
      now.toISOString(),
      200
    )
  })
  it('fails closed if current source curation cannot be checked', async () => {
    const { db } = database()
    mocks.db.mockResolvedValue(db)
    mocks.allowed.mockRejectedValue(Error('curation unavailable'))
    expect((await homeDashboardRead(context, now)).brands).toMatchObject([
      { emails: [], unavailable: true }
    ])
  })
  it('keeps missing provider reports unavailable and does not claim demo data is real', async () => {
    const { db } = database()
    mocks.db.mockResolvedValue(db)
    mocks.results.mockRejectedValue(Error('results unavailable'))
    expect((await homeDashboardRead(context, now)).performance).toBeNull()
    mocks.db.mockResolvedValue(null)
    expect(
      await homeDashboardRead({ ...context, tenantRole: 'staff' }, now)
    ).toMatchObject({ owner: false, brands: null, performance: null })
  })
})
