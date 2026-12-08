// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
const mocks = vi.hoisted(() => ({
  client: vi.fn(),
  context: vi.fn(),
  allowed: vi.fn(),
  originals: vi.fn(),
  rows: {} as Record<string, unknown[]>,
  calls: [] as { table: string; method: string; args: unknown[] }[],
  failed: ''
}))
vi.mock('@/features/auth/application/request-context', () => ({
  requireRequestContext: mocks.context
}))
vi.mock('@/lib/supabase/server', () => ({ createClient: mocks.client }))
vi.mock('@/features/inbox/observer-access', () => ({
  observerAllowed: mocks.allowed
}))
vi.mock('@/features/inbox/original-previews', () => ({
  originalPreviews: mocks.originals
}))
import { searchCampaignDesigns } from './design-search'
import { designScore } from './design-model'
import { openingContext, openingQuery } from './creation'

beforeEach(() => {
  vi.clearAllMocks()
  mocks.calls.length = 0
  mocks.failed = ''
  mocks.rows = {
    competitor_subscriptions: [
      { capture_id: 'visible' },
      { capture_id: 'hidden' }
    ],
    competitor_hidden: [{ capture_id: 'hidden' }],
    competitor_emails: [
      {
        id: 'reference',
        capture_id: 'visible',
        subject: 'The new collection is here',
        safe_html: '<h1>Collection</h1>',
        text_content: 'Meet our collection',
        synthetic: false,
        inbox_message_id: 'message',
        format_override: 'design'
      }
    ],
    competitor_captures: [
      { id: 'visible', brand_name: 'Fixture sender', domain: 'fixture.test' }
    ]
  }
  mocks.context.mockResolvedValue({ tenantId: 'session-tenant' })
  mocks.allowed.mockImplementation(async (rows) => rows)
  mocks.originals.mockResolvedValue(
    new Map([['reference', { html: '<h1>Authorized original</h1>' }]])
  )
  mocks.client.mockResolvedValue({
    from: (table: string) => {
      const q: Record<string, unknown> = {}
      for (const method of [
        'select',
        'eq',
        'in',
        'is',
        'not',
        'gte',
        'order',
        'limit'
      ])
        q[method] = (...args: unknown[]) => {
          mocks.calls.push({ table, method, args })
          return q
        }
      q.then = (resolve: (value: unknown) => unknown) =>
        Promise.resolve({
          data: mocks.rows[table] ?? [],
          error: mocks.failed === table ? { code: 'failure' } : null
        }).then(resolve)
      return q
    }
  })
})
describe('campaign design discovery', () => {
  it('uses session membership, excludes hidden brands, samples and removed/stale/untagged emails before returning originals', async () => {
    const result = await searchCampaignDesigns('product drop')
    expect(result.error).toBeNull()
    expect(result.items).toEqual([
      expect.objectContaining({
        id: 'reference',
        source: 'Fixture sender',
        channel: 'email_design',
        html: expect.stringContaining('Authorized original')
      })
    ])
    expect(mocks.context).toHaveBeenCalledWith('client')
    for (const table of ['competitor_subscriptions', 'competitor_hidden'])
      expect(mocks.calls).toContainEqual({
        table,
        method: 'eq',
        args: ['tenant_id', 'session-tenant']
      })
    expect(mocks.calls).toContainEqual({
      table: 'competitor_emails',
      method: 'in',
      args: ['capture_id', ['visible']]
    })
    for (const [method, args] of [
      ['eq', ['synthetic', false]],
      ['eq', ['labels_state', 'tagged']],
      ['is', ['removed_at', null]],
      ['limit', [400]]
    ] as const)
      expect(mocks.calls).toContainEqual({
        table: 'competitor_emails',
        method,
        args
      })
    expect(
      mocks.calls.some(
        (c) =>
          c.table === 'competitor_emails' &&
          c.method === 'gte' &&
          c.args[0] === 'received_at'
      )
    ).toBe(true)
  })
  it('rechecks human curation and never loads denied originals', async () => {
    mocks.allowed.mockResolvedValue([])
    expect(await searchCampaignDesigns('drop')).toEqual({
      items: [],
      error: null
    })
    expect(mocks.originals).not.toHaveBeenCalled()
  })
  it('shows a genuine empty library without searching other workspaces', async () => {
    mocks.rows.competitor_subscriptions = []
    expect(await searchCampaignDesigns('drop')).toEqual({
      items: [],
      error: null
    })
    expect(mocks.calls.some((c) => c.table === 'competitor_emails')).toBe(false)
  })
  it('returns no unrelated campaign and only loads six matching previews', async () => {
    expect((await searchCampaignDesigns('espresso')).items).toEqual([])
    expect(mocks.originals).not.toHaveBeenCalled()
    mocks.rows.competitor_emails = Array.from({ length: 12 }, (_, i) => ({
      ...(mocks.rows.competitor_emails[0] as object),
      id: String(i)
    }))
    expect((await searchCampaignDesigns('drop')).items).toHaveLength(6)
    expect(mocks.originals.mock.calls[0]?.[0]).toHaveLength(6)
  })
  it('validates untrusted input and reports read failure without leaking data', async () => {
    expect((await searchCampaignDesigns({ tenantId: 'other' })).error).toMatch(
      /120 characters/
    )
    expect(mocks.client).not.toHaveBeenCalled()
    mocks.failed = 'competitor_hidden'
    expect(await searchCampaignDesigns('drop')).toEqual({
      items: [],
      error: 'Could not search your campaign library. Try again.'
    })
  })
  it('matches campaign vocabulary and keeps selected reference intent through navigation and direct chat', () => {
    expect(designScore('product drop', 'New arrivals', '')).toBeGreaterThan(0)
    expect(designScore('restock', 'Back in stock', '')).toBeGreaterThan(0)
    expect(
      designScore('founder note', 'A letter from our founder', '')
    ).toBeGreaterThan(designScore('founder note', 'Sale', 'A letter'))
    expect(designScore('summer', 'Winter collection', '')).toBe(0)
    expect(designScore('restock', 'Cashback offer', '')).toBe(0)
    expect(designScore('sale', 'Office news', '')).toBe(0)
    const opening = {
      mode: 'sequence',
      purpose: 'Restock',
      date: '2026-12-10',
      reference: 'chosen-reference'
    } as const
    expect(new URLSearchParams(openingQuery(opening)).get('purpose')).toBe(
      'Restock'
    )
    expect(new URLSearchParams(openingQuery(opening)).get('reference')).toBe(
      'chosen-reference'
    )
    expect(openingContext(opening)).toContain('Restock campaign sequence')
    expect(openingContext(opening)).toContain('chosen-reference')
  })
})
