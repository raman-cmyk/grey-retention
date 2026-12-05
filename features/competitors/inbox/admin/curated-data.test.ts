// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
const mocks = vi.hoisted(() => ({
  client: vi.fn(),
  originals: vi.fn(async () => new Map()),
  allowed: vi.fn()
}))
vi.mock('@/lib/supabase/server', () => ({ createClient: mocks.client }))
vi.mock('../original-previews', () => ({ originalPreviews: mocks.originals }))
vi.mock('../observer-access', () => ({ observerAllowed: mocks.allowed }))
import { curatedAdminData } from './curated-data'
import { curatedSelection } from './curated-model'
import type { ObserverCatalog } from '../observer-sheet'

type Row = Record<string, unknown>
function fixture(over: Record<string, Row[] | null> = {}) {
  const tables: Record<string, Row[] | null> = {
    competitor_captures: [
      {
        id: 'cap',
        domain: 'northwind.com',
        brand_name: 'Northwind',
        niche: 'apparel',
        synthetic: false
      },
      {
        id: 'noise',
        domain: 'marketplace.com',
        brand_name: 'Marketplace',
        synthetic: false
      }
    ],
    competitor_emails: [
      {
        id: 'e1',
        capture_id: 'cap',
        external_id: 'e1',
        inbox_message_id: 'm1',
        subject: 'Launch',
        text_content: 'Hello',
        safe_html: '<p>Hello</p>',
        received_at: '2026-12-01T12:00:00Z',
        synthetic: false,
        format_override: null,
        removed_at: null
      },
      { id: 'noise', capture_id: 'noise', subject: 'Noise', synthetic: false },
      {
        id: 'unrated',
        capture_id: 'cap',
        synthetic: false,
        external_id: 'unrated',
        received_at: '2026-12-02T12:00:00Z'
      }
    ],
    inbox_mailboxes: [
      {
        last_polled_at: '2026-12-01T12:00:00Z',
        last_error_code: null,
        paused_until: null
      }
    ],
    competitor_best_picks: [],
    ...over
  }
  const asked: string[] = []
  const from = (table: string) => {
    asked.push(table)
    let rows = tables[table] ?? []
    const fail = tables[table] === null
    const chain = {
      select: () => chain,
      in: (column: string, ids: unknown[]) => {
        rows = rows.filter((r) => ids.includes(r[column]))
        return chain
      },
      eq: (column: string, value: unknown) => {
        rows = rows.filter((r) => r[column] === value)
        return chain
      },
      order: () => chain,
      range: async (start: number, end: number) => ({
        data: rows.slice(start, end + 1),
        error: fail ? { code: 'down' } : null
      }),
      maybeSingle: async () => ({
        data: rows[0] ?? null,
        error: fail ? { code: 'down' } : null
      }),
      then: (resolve: (value: unknown) => unknown) =>
        Promise.resolve({
          data: rows,
          error: fail ? { code: 'down' } : null
        }).then(resolve)
    }
    return chain
  }
  mocks.client.mockResolvedValue({
    from,
    rpc: async () => ({
      data: [
        {
          capture_id: 'request',
          domain: 'requested.com',
          subscription_status: 'pending',
          brand_name: null,
          pending_since: '2026-12-01T12:00:00Z',
          approved: 0,
          workspaces: []
        }
      ],
      error: null
    })
  })
  mocks.allowed.mockImplementation(
    async (rows: Row[], source: { read: () => Promise<{ id: string }[]> }) => {
      const selected = await source.read()
      return rows.filter((r) => selected.some((e) => e.id === r.id))
    }
  )
  const catalog: ObserverCatalog = {
    brands: [
      { id: 'b1', domain: 'northwind.com' },
      { id: 'b2', domain: 'newbrand.com' }
    ],
    emails: [
      {
        id: 'e1',
        domain: 'northwind.com',
        alias: '',
        sender: '',
        gmailId: '',
        messageId: ''
      }
    ]
  }
  const source = { readCatalog: vi.fn(async () => catalog) }
  return { asked, source, catalog, tables }
}
afterEach(() => vi.clearAllMocks())
describe('curated competitor admin', () => {
  it('shows every approved brand before import, with niche unset and zero emails, and excludes unrelated captures', async () => {
    const f = fixture()
    const data = await curatedAdminData(curatedSelection({}), f.source)
    expect(data.brands.map((b) => [b.id, b.domain, b.niche, b.emails])).toEqual(
      [
        ['b1', 'northwind.com', 'apparel', 1],
        ['b2', 'newbrand.com', null, 0]
      ]
    )
    expect(data.brands[1].captureId).toBeNull()
    expect(data.totalEmails).toBe(1)
    expect(data.emails).toEqual([])
    expect(mocks.originals).toHaveBeenCalledWith([])
    expect(f.asked).not.toContain('ops_tasks')
    expect(f.asked).not.toContain('inbox_messages')
  })
  it('uses only approved current-brand emails and loads originals for the selected page', async () => {
    const f = fixture()
    mocks.originals.mockResolvedValue(
      new Map([['m1', { html: '<p>Original</p>', format: 'design' }]])
    )
    const data = await curatedAdminData(
      curatedSelection({ view: 'emails', brand: 'northwind.com' }),
      f.source
    )
    expect(data.emails).toMatchObject([
      { id: 'e1', format: 'design', original: { html: '<p>Original</p>' } }
    ])
    expect(mocks.originals).toHaveBeenCalledWith([
      expect.objectContaining({ id: 'e1' })
    ])
    expect(data.matchingEmails).toBe(1)
    expect(data.requests.map((r) => r.domain)).toEqual(['requested.com'])
  })
  it('does not retain brands after their rating changes, or fall back to sender data when the Sheet fails', async () => {
    const f = fixture()
    f.catalog.brands = []
    f.catalog.emails = []
    expect(
      (await curatedAdminData(curatedSelection({}), f.source)).brands
    ).toEqual([])
    f.source.readCatalog.mockRejectedValueOnce(Error('sheet unavailable'))
    await expect(
      curatedAdminData(curatedSelection({}), f.source)
    ).rejects.toThrow('sheet unavailable')
  })
  it('reports a database failure instead of presenting an empty approved list', async () => {
    const f = fixture({ competitor_captures: null })
    await expect(
      curatedAdminData(curatedSelection({}), f.source)
    ).rejects.toThrow('Competitor inbox unavailable')
    mocks.client.mockResolvedValue(null)
    await expect(
      curatedAdminData(curatedSelection({}), f.source)
    ).rejects.toThrow('Admin session unavailable')
  })
})
