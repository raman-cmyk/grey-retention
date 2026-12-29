// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
const mocks = vi.hoisted(() => ({
  client: vi.fn(),
  context: vi.fn(),
  allowed: vi.fn(),
  originals: vi.fn(),
  niche: vi.fn(),
  workspace: vi.fn(),
  catalog: vi.fn(),
  service: vi.fn(),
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
vi.mock('@/features/onboarding/suggested-competitors', () => ({
  readCompetitorSuggestions: mocks.niche,
  readWorkspaceNiche: mocks.workspace
}))
vi.mock('@/lib/supabase/service', () => ({
  createServiceClient: mocks.service
}))
vi.mock('@/features/admin-email-catalog/references', () => ({
  readCatalogNiche: mocks.catalog,
  readCatalogReference: async () => null
}))
import {
  searchCampaignDesigns,
  searchHolidayDesigns,
  searchLikeDesigns
} from './design-search'
import { designScore } from './design-model'
import { openingContext, openingQuery } from './creation'
import { originalReferenceLayout } from './reference-layout'

beforeEach(() => {
  vi.clearAllMocks()
  mocks.calls.length = 0
  mocks.failed = ''
  mocks.niche.mockResolvedValue([])
  mocks.workspace.mockResolvedValue({ live: true, industry: 'beauty' })
  mocks.catalog.mockResolvedValue(null)
  mocks.service.mockReturnValue(null)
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
    new Map([['message', { html: '<h1>Authorized original</h1>' }]])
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
        'or',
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
describe('holiday designs', () => {
  const email = (id: string, subject: string, text_content = '') => ({
    ...(mocks.rows.competitor_emails![0] as object),
    id,
    subject,
    text_content
  })
  const libraryEmail = (id: string, moment: string, canUseDesign = true) => ({
    id,
    title: `Library ${id}`,
    from: 'Library brand',
    text: '',
    catalog: { brandKey: null, search: '', moment, canUseDesign }
  })
  it('puts the clicked holiday first and marks what fills the rest', async () => {
    mocks.rows.competitor_emails = [
      email('body', 'Last orders', 'Ready for the New Year'),
      email('other', 'Christmas gifts'),
      email('subject', 'Happy New Year'),
      email('none', 'New arrivals')
    ]
    const { items, error } = await searchHolidayDesigns('New Year’s Eve')
    expect(error).toBeNull()
    expect(items.map((x) => [x.id, !!x.otherHoliday])).toEqual([
      ['subject', false],
      ['body', false],
      ['other', true]
    ])
    expect(mocks.calls).toContainEqual({
      table: 'competitor_emails',
      method: 'in',
      args: ['capture_id', ['visible']]
    })
    expect(mocks.calls).toContainEqual({
      table: 'competitor_emails',
      method: 'eq',
      args: ['synthetic', false]
    })
  })
  it('adds usable library designs of the store’s own industry only', async () => {
    mocks.rows.competitor_emails = []
    mocks.service.mockReturnValue(await mocks.client())
    mocks.catalog.mockResolvedValue({
      items: [
        libraryEmail('yes', 'new year New Year’s Eve'),
        libraryEmail('unusable', 'new year', false)
      ],
      hydrate: async (items: object[]) =>
        items.map((item) => ({
          ...item,
          screenshot: { url: 'https://x.test/a.jpg', width: 1, height: 1 }
        }))
    })
    const { items } = await searchHolidayDesigns('New Year’s Eve')
    expect(items.map((x) => x.id)).toEqual(['yes'])
    expect(items[0]!.html).toContain('https://x.test/a.jpg')
    expect(mocks.catalog).toHaveBeenCalledWith(expect.anything(), 'beauty')
    mocks.workspace.mockResolvedValue({ live: true, industry: 'other' })
    expect((await searchHolidayDesigns('New Year’s Eve')).items).toEqual([])
  })
  it('keeps hidden, denied and plain text emails out', async () => {
    mocks.rows.competitor_emails = [
      { ...email('text', 'Happy New Year'), format_override: 'text' }
    ]
    expect((await searchHolidayDesigns('New Year’s Eve')).items).toEqual([])
    mocks.rows.competitor_emails = [email('a', 'Happy New Year')]
    mocks.allowed.mockResolvedValue([])
    expect((await searchHolidayDesigns('New Year’s Eve')).items).toEqual([])
    mocks.allowed.mockImplementation(async (rows) => rows)
    mocks.service.mockReturnValue(await mocks.client())
    mocks.rows.competitor_subscriptions = []
    mocks.niche.mockResolvedValue([{ captureId: 'hidden' }])
    expect((await searchHolidayDesigns('New Year’s Eve')).items).toEqual([])
  })
  it('shows followed brands when a library preview fails', async () => {
    mocks.rows.competitor_emails = [email('own', 'Happy New Year')]
    mocks.service.mockReturnValue(await mocks.client())
    mocks.catalog.mockResolvedValue({
      items: [libraryEmail('broken', 'new year')],
      hydrate: async () => Promise.reject(Error('storage'))
    })
    const { items, error } = await searchHolidayDesigns('New Year’s Eve')
    expect(error).toBeNull()
    expect(items.map((x) => x.id)).toEqual(['own'])
  })
  it('finds designs by GROS’s words for the email, then others when they are few', async () => {
    mocks.rows.competitor_emails = [
      email('plain', 'Meet the makers of your balm'),
      email('sale', 'The winter sale: 20% off')
    ]
    const { items } = await searchLikeDesigns('Sale!, 20% off')
    expect(items.map((x) => [x.id, !!x.otherHoliday])).toEqual([
      ['sale', false],
      ['plain', true]
    ])
    expect((await searchLikeDesigns('')).items).toHaveLength(2)
    mocks.rows.competitor_emails = [email('odd', 'Tallow, explained')]
    expect((await searchLikeDesigns('Sale!, 20% off')).items).toMatchObject([
      { id: 'odd', otherHoliday: true }
    ])
    expect((await searchLikeDesigns(['nope'])).error).toMatch(/what your email/)
  })
  it('refuses bad input and hides a failed read', async () => {
    expect((await searchHolidayDesigns({})).error).toMatch(/Choose a holiday/)
    mocks.failed = 'competitor_hidden'
    expect(await searchHolidayDesigns('Easter')).toEqual({
      items: [],
      error: 'Could not search your campaign library. Try again.'
    })
  })
})
describe('campaign design discovery', () => {
  it('reads an untagged original by its inbox-message key and exposes structure without source copy or assets', async () => {
    mocks.originals.mockResolvedValue(
      new Map([
        [
          'message',
          {
            html: '<table width="600"><tr><td><img width="600" src="https://private.example/image.jpg"></td></tr><tr><td><p>Private competitor words 987</p></td></tr></table>'
          }
        ]
      ])
    )
    const got = await originalReferenceLayout(
      await mocks.client(),
      'session-tenant',
      'reference',
      Date.now()
    )
    expect(got?.sections).toEqual(
      expect.arrayContaining([expect.objectContaining({ type: 'wide_image' })])
    )
    expect(JSON.stringify(got)).not.toMatch(
      /private.example|Private competitor words|image.jpg|<table/
    )
    expect(got?.note).toMatch(/inferred from markup/)
    expect(mocks.calls).toContainEqual({
      table: 'competitor_emails',
      method: 'in',
      args: ['capture_id', ['visible']]
    })
    expect(mocks.calls).toContainEqual({
      table: 'competitor_emails',
      method: 'eq',
      args: ['synthetic', false]
    })
  })
  it('never reads originals from hidden or curator-denied references', async () => {
    mocks.rows.competitor_subscriptions = [{ capture_id: 'hidden' }]
    expect(
      await originalReferenceLayout(
        await mocks.client(),
        'session-tenant',
        'reference',
        Date.now()
      )
    ).toBeNull()
    expect(mocks.originals).not.toHaveBeenCalled()
    mocks.rows.competitor_subscriptions = [{ capture_id: 'visible' }]
    mocks.allowed.mockResolvedValue([])
    expect(
      await originalReferenceLayout(
        await mocks.client(),
        'session-tenant',
        'reference',
        Date.now()
      )
    ).toBeNull()
    expect(mocks.originals).not.toHaveBeenCalled()
  })
  it('uses a current niche original without a subscription and rechecks the same tenant suggestions', async () => {
    mocks.rows.competitor_subscriptions = []
    mocks.niche.mockResolvedValue([
      { captureId: 'visible', domain: 'fixture.test', name: 'Fixture sender' }
    ])
    const db = await mocks.client()
    const now = Date.now()
    const got = await originalReferenceLayout(
      db,
      'session-tenant',
      'reference',
      now
    )
    expect(got?.id).toBe('reference')
    expect(mocks.niche).toHaveBeenCalledWith(db, 'session-tenant', {
      service: db,
      now: new Date(now)
    })
    expect(mocks.calls).toContainEqual({
      table: 'competitor_emails',
      method: 'eq',
      args: ['id', 'reference']
    })
    expect(mocks.calls).toContainEqual({
      table: 'competitor_emails',
      method: 'in',
      args: ['capture_id', ['visible']]
    })
    expect(
      mocks.calls.some((c) => ['insert', 'update', 'upsert'].includes(c.method))
    ).toBe(false)
  })
  it('denies references outside the current niche, hidden brands and failed eligibility reads before loading originals', async () => {
    mocks.rows.competitor_subscriptions = []
    const db = await mocks.client()
    const now = Date.now()
    mocks.niche.mockResolvedValue([{ captureId: 'other-niche' }])
    expect(
      await originalReferenceLayout(db, 'session-tenant', 'reference', now)
    ).toBeNull()
    mocks.niche.mockResolvedValue([{ captureId: 'hidden' }])
    expect(
      await originalReferenceLayout(db, 'session-tenant', 'reference', now)
    ).toBeNull()
    mocks.niche.mockRejectedValue(Error('niche unavailable'))
    expect(
      await originalReferenceLayout(db, 'session-tenant', 'reference', now)
    ).toBeNull()
    expect(mocks.originals).not.toHaveBeenCalled()
  })
  it('does not load a niche original after human curation denies it', async () => {
    mocks.rows.competitor_subscriptions = []
    mocks.niche.mockResolvedValue([{ captureId: 'visible' }])
    mocks.allowed.mockResolvedValue([])
    expect(
      await originalReferenceLayout(
        await mocks.client(),
        'session-tenant',
        'reference',
        Date.now()
      )
    ).toBeNull()
    expect(mocks.originals).not.toHaveBeenCalled()
  })
  it('uses session membership, excludes hidden brands, samples and removed or stale emails before returning originals', async () => {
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
    expect(mocks.calls.some((c) => c.args[0] === 'labels_state')).toBe(false)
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
