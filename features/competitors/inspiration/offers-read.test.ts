// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({
  client: vi.fn(),
  service: vi.fn(),
  emails: vi.fn(),
  originals: vi.fn(),
  allowed: vi.fn()
}))
vi.mock('server-only', () => ({}))
vi.mock('@/lib/supabase/server', () => ({ createClient: m.client }))
vi.mock('@/lib/supabase/service', () => ({ createServiceClient: m.service }))
vi.mock('@/features/competitors/inbox/observer-access', () => ({
  observerAllowed: m.allowed
}))
vi.mock('./breakdown-run', () => ({
  brandEmails: m.emails,
  reportOriginals: m.originals
}))
import { readCompetitorOffers, readOfferEmail } from './offers-read'
import { emailOffers } from './offers'

const now = Date.parse('2026-12-09T12:00:00Z')
const recent = new Date(now - 86400000).toISOString()
const follow = {
  tenant_id: 'tenant-a',
  active: true,
  capture_id: 'capture-a',
  competitor_captures: { domain: 'northwind.example' }
}
const email = {
  id: 'email-a',
  capture_id: 'capture-a',
  subject: 'Save 20% off',
  received_at: recent,
  removed_at: null,
  inbox_message_id: 'private-message',
  external_id: 'message:a',
  synthetic: false,
  text_content: 'Save 20% off',
  safe_html: '<p>Saved</p>'
}

function database(over: Record<string, Record<string, unknown>[]> = {}) {
  const tables = {
    competitor_subscriptions: [follow],
    competitor_hidden: [],
    competitor_emails: [email],
    ...over
  } as Record<string, Record<string, unknown>[]>
  const filters: unknown[] = []
  const from = (table: string) => {
    let rows = tables[table] ?? []
    const builder = {
      select: () => builder,
      eq: (key: string, value: unknown) => {
        filters.push([table, key, value])
        rows = rows.filter(
          (r) =>
            key
              .split('.')
              .reduce<unknown>(
                (v, k) => (v as Record<string, unknown>)?.[k],
                r
              ) === value
        )
        return builder
      },
      is: (key: string, value: unknown) => {
        rows = rows.filter((r) => r[key] === value)
        return builder
      },
      gte: (key: string, value: string) => {
        rows = rows.filter((r) => String(r[key]) >= value)
        return builder
      },
      limit: (n: number) => {
        rows = rows.slice(0, n)
        return builder
      },
      then: (resolve: (v: unknown) => unknown) =>
        resolve({ data: rows, error: null })
    }
    return builder
  }
  return { db: { from }, filters }
}

beforeEach(() => {
  vi.clearAllMocks()
  m.client.mockResolvedValue(database().db)
  m.service.mockReturnValue({ service: true })
  m.allowed.mockImplementation(async (rows) => rows)
  m.originals.mockResolvedValue(
    new Map([['private-message', { html: '<p>Authorized original</p>' }]])
  )
  m.emails.mockResolvedValue([
    {
      id: 'email-a',
      subject: '20% off',
      receivedAt: recent,
      facts: null,
      offers: emailOffers({ subject: '20% off' })
    }
  ])
})

describe('Offer report authorization', () => {
  it('reads only this workspace’s active visible follow before original evidence', async () => {
    const { db, filters } = database()
    m.client.mockResolvedValue(db)
    expect(
      await readCompetitorOffers('tenant-a', 'northwind.example', now)
    ).toMatchObject({ emails: 1, offers: [{ label: '20% off' }] })
    expect(filters).toContainEqual([
      'competitor_subscriptions',
      'tenant_id',
      'tenant-a'
    ])
    expect(m.emails).toHaveBeenCalledWith({ service: true }, 'capture-a', now, {
      includeOffers: true
    })
  })
  it('refuses another workspace, hidden brands and inactive follows without private reads', async () => {
    expect(
      await readCompetitorOffers('tenant-b', 'northwind.example', now)
    ).toBeNull()
    m.client.mockResolvedValue(
      database({
        competitor_hidden: [{ tenant_id: 'tenant-a', capture_id: 'capture-a' }]
      }).db
    )
    expect(
      await readCompetitorOffers('tenant-a', 'northwind.example', now)
    ).toBeNull()
    m.client.mockResolvedValue(
      database({ competitor_subscriptions: [{ ...follow, active: false }] }).db
    )
    expect(
      await readCompetitorOffers('tenant-a', 'northwind.example', now)
    ).toBeNull()
    expect(m.emails).not.toHaveBeenCalled()
    expect(m.originals).not.toHaveBeenCalled()
  })
  it('reauthorizes an individual source and returns only the display fields', async () => {
    const result = await readOfferEmail(
      'tenant-a',
      'northwind.example',
      'email-a',
      now
    )
    expect(result).toEqual({
      ok: true,
      email: {
        id: 'email-a',
        subject: 'Save 20% off',
        at: recent,
        html: '<p>Authorized original</p>',
        text: 'Save 20% off'
      }
    })
    expect(JSON.stringify(result)).not.toContain('private-message')
  })
  it('refuses removed, old, other-capture and no-longer-curated source IDs', async () => {
    for (const change of [
      { removed_at: recent },
      { received_at: '2025-01-01T00:00:00Z' },
      { capture_id: 'another-capture' }
    ]) {
      m.client.mockResolvedValue(
        database({ competitor_emails: [{ ...email, ...change }] }).db
      )
      expect(
        await readOfferEmail('tenant-a', 'northwind.example', 'email-a', now)
      ).toMatchObject({ ok: false })
    }
    m.client.mockResolvedValue(database().db)
    m.allowed.mockResolvedValue([])
    expect(
      await readOfferEmail('tenant-a', 'northwind.example', 'email-a', now)
    ).toMatchObject({ ok: false })
    expect(m.originals).not.toHaveBeenCalled()
  })
})
