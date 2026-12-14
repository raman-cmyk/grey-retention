// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
const mocks = vi.hoisted(() => ({
  client: vi.fn(),
  service: vi.fn(),
  context: vi.fn(),
  allowed: vi.fn(),
  originals: vi.fn(),
  niche: vi.fn(),
  observer: vi.fn(),
  kind: vi.fn(),
  rows: {} as Record<string, unknown[]>,
  calls: [] as { who: string; table: string; method: string; args: unknown[] }[]
}))
vi.mock('@/features/auth/application/request-context', () => ({
  requireRequestContext: mocks.context
}))
vi.mock('@/lib/supabase/server', () => ({ createClient: mocks.client }))
vi.mock('@/lib/supabase/service', () => ({
  createServiceClient: mocks.service
}))
vi.mock('@/features/inbox/observer-access', () => ({
  observerAllowed: mocks.allowed
}))
vi.mock('@/features/inbox/observer-sheet', () => ({
  observerEnabled: mocks.observer
}))
vi.mock('@/features/inbox/original-previews', () => ({
  originalPreviews: mocks.originals
}))
vi.mock('@/features/onboarding/suggested-competitors', () => ({
  readCompetitorSuggestions: mocks.niche
}))
vi.mock('./store-kind', () => ({ readStoreKind: mocks.kind }))
import { sequenceDesigns } from './sequence-designs'

const fake = (who: string) => ({
  from: (table: string) => {
    const q: Record<string, unknown> = {}
    for (const method of [
      'select',
      'eq',
      'in',
      'is',
      'not',
      'or',
      'gte',
      'order',
      'limit'
    ])
      q[method] = (...args: unknown[]) => {
        mocks.calls.push({ who, table, method, args })
        return q
      }
    q.then = (resolve: (value: unknown) => unknown) =>
      Promise.resolve({ data: mocks.rows[table] ?? [], error: null }).then(
        resolve
      )
    return q
  }
})

const row = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  capture_id: 'followed',
  external_id: id,
  subject: id,
  text_content: 'words',
  inbox_message_id: `m-${id}`,
  synthetic: false,
  format_override: 'design',
  industry: 'apparel',
  email_type: 'sale',
  offer_type: 'percent_off',
  season: 'black_friday',
  safe_html: `<h1>${id}</h1>`,
  ...over
})

beforeEach(() => {
  vi.clearAllMocks()
  mocks.calls.length = 0
  mocks.context.mockResolvedValue({ tenantId: 'session-tenant' })
  mocks.client.mockResolvedValue(fake('workspace'))
  mocks.service.mockReturnValue(fake('service'))
  mocks.allowed.mockImplementation(async (rows) => rows)
  mocks.originals.mockResolvedValue(new Map())
  mocks.observer.mockReturnValue(false)
  mocks.kind.mockResolvedValue({ industry: 'apparel', style: 'streetwear' })
  mocks.niche.mockResolvedValue([
    { captureId: 'niche-sample', domain: 'niche.example', name: 'Niche' },
    { captureId: 'niche-real', domain: 'real-brand.com', name: 'Real' },
    { captureId: 'hidden', domain: 'hidden.example', name: 'Hidden' }
  ])
  mocks.rows = {
    competitor_subscriptions: [
      { capture_id: 'followed' },
      { capture_id: 'hidden' }
    ],
    competitor_hidden: [{ capture_id: 'hidden' }],
    competitor_emails: [
      row('followed bf'),
      row('followed plain sale', { season: 'none' }),
      row('followed bf text', { format_override: 'text' }),
      row('niche bf', { capture_id: 'niche-sample', synthetic: true })
    ],
    competitor_captures: [
      { id: 'followed', brand_name: 'Followed brand', domain: 'f.test' },
      { id: 'niche-sample', brand_name: 'Niche brand', domain: 'niche.example' }
    ]
  }
})

describe('designs for a sequence', () => {
  it('reads only Black Friday designs from followed and niche brands', async () => {
    const got = await sequenceDesigns('bfcm')
    expect(got.error).toBeNull()
    expect(got.items.map((i) => [i.id, i.followed])).toEqual([
      ['followed bf', true],
      ['niche bf', false]
    ])
    expect(got.items[0]).toMatchObject({
      brand: 'Followed brand',
      season: 'black_friday',
      html: expect.stringContaining('followed bf')
    })
    expect(mocks.calls).toContainEqual({
      who: 'service',
      table: 'competitor_emails',
      method: 'or',
      args: ['season.in.(black_friday,cyber_monday)']
    })
    // Never a hidden brand, and a real niche brand only with Observer on.
    expect(mocks.calls).toContainEqual({
      who: 'service',
      table: 'competitor_emails',
      method: 'in',
      args: ['capture_id', ['followed', 'niche-sample']]
    })
  })

  it('reads a non-seasonal sequence by its kinds of email', async () => {
    mocks.niche.mockResolvedValue([])
    mocks.rows.competitor_emails = [
      row('restock', { email_type: 'restock', season: 'none' })
    ]
    const got = await sequenceDesigns('restock')
    expect(got.items.map((i) => i.id)).toEqual(['restock'])
    const or = mocks.calls.find(
      (c) => c.table === 'competitor_emails' && c.method === 'or'
    )
    expect(or?.args[0]).toMatch(/^email_type\.in\.\(.*restock/)
    // Without niche brands the workspace's own client reads its follows.
    expect(or?.who).toBe('workspace')
  })

  it('refuses an unknown sequence and survives a failed read', async () => {
    expect(await sequenceDesigns('nope')).toEqual({
      items: [],
      error: 'This sequence is not available.'
    })
    mocks.rows.competitor_subscriptions = undefined as never
    mocks.client.mockResolvedValue({
      from: () => {
        throw Error('down')
      }
    })
    expect((await sequenceDesigns('bfcm')).error).toMatch(/GROS will pick/)
  })
})
