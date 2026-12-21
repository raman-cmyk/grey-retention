// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const supabase = vi.hoisted(() => ({ createClient: vi.fn() }))
vi.mock('@/lib/supabase/server', () => supabase)
import { competitorAdminData, recentAdminEmails } from './competitors'

type Answer = { data: unknown; error: { code: string } | null }
const ok = (data: unknown): Answer => ({ data, error: null })

/** The admin's own client: one answer per table or function. */
function client(answers: Record<string, Answer>) {
  const asked: [string, ...unknown[]][] = []
  const from = (table: string) => {
    const chain: Record<string, unknown> = {}
    for (const op of ['select', 'eq', 'in', 'order', 'limit'])
      chain[op] = (...args: unknown[]) => {
        asked.push([`${table}.${op}`, ...args])
        return chain
      }
    chain.maybeSingle = async () => answers[table]
    chain.then = (resolve: (v: unknown) => unknown) =>
      Promise.resolve(answers[table]).then(resolve)
    return chain
  }
  const rpc = async (name: string) => answers[name]
  return { db: { from, rpc }, asked }
}

const email = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  capture_id: 'cap',
  subject: `Subject ${id}`,
  received_at: '2026-12-01T10:00:00Z',
  synthetic: false,
  safe_html: '<p>Mostly words and no picture at all.</p>',
  text_content: 'Mostly words and no picture at all.',
  format_override: null,
  removed_at: null,
  inbox_message_id: `m-${id}`,
  ...over
})

const answers = (): Record<string, Answer> => ({
  inbox_mailboxes: ok({
    last_polled_at: '2026-12-04T09:00:00Z',
    last_error_code: null,
    paused_until: null
  }),
  admin_followed_brands: ok([
    {
      capture_id: 'cap',
      domain: 'wild.com',
      brand_name: null,
      subscription_status: 'pending',
      pending_since: '2026-12-01T10:00:00Z',
      approved: 0,
      workspaces: [{ name: 'Cedar Lane', since: '2026-12-01T10:00:00Z' }, 7]
    }
  ]),
  admin_inbox_senders: ok([
    {
      sender: 'news.wild.com',
      emails: 3,
      waiting: 1,
      last_received_at: '2026-12-02T10:00:00Z',
      brands: null,
      synthetic: false
    }
  ]),
  competitor_emails: ok([
    email('e1', {
      format_override: 'design',
      removed_at: '2026-12-03T10:00:00Z'
    })
  ]),
  competitor_best_picks: ok([
    { email_id: 'e1', note: 'Clear hero.', picked_at: '2026-12-03T10:00:00Z' },
    { email_id: 'old', note: 'Still good.', picked_at: '2026-11-03T10:00:00Z' }
  ]),
  inbox_messages: ok([{ id: 'm-e1', from_domain: 'news.wild.com' }]),
  competitor_captures: ok([
    { id: 'cap', domain: 'wild.com', brand_name: 'Wild Paws' }
  ])
})

beforeEach(() => vi.clearAllMocks())

describe('competitorAdminData (GROS-INS-003)', () => {
  it('reads what the page shows with the admin’s own session', async () => {
    const all = answers()
    // The second competitor_emails read (picks older than the latest 30).
    let emailReads = 0
    const fake = client(all)
    const from = fake.db.from
    fake.db.from = (table: string) => {
      if (table === 'competitor_emails' && emailReads++ === 1)
        return from('picked_emails')
      return from(table)
    }
    all.picked_emails = ok([
      { id: 'old', capture_id: 'cap', subject: 'Older pick', synthetic: false }
    ])
    supabase.createClient.mockResolvedValue(fake.db)
    const data = await competitorAdminData({})
    expect(data?.collector).toMatchObject({
      inbox: 'sample',
      lastReadAt: '2026-12-04T09:00:00Z'
    })
    expect(data?.requests).toEqual([
      {
        captureId: 'cap',
        domain: 'wild.com',
        name: 'wild.com',
        status: 'pending',
        requestedAt: '2026-12-01T10:00:00Z',
        approved: 0,
        // A malformed entry is left out.
        stores: [{ name: 'Cedar Lane', since: '2026-12-01T10:00:00Z' }]
      }
    ])
    expect(data?.senders[0]?.brands).toEqual([])
    expect(data?.emails).toEqual([
      expect.objectContaining({
        id: 'e1',
        brand: 'Wild Paws',
        sender: 'news.wild.com',
        format: 'design',
        rule: 'text',
        corrected: true,
        removed: true,
        pick: 'Clear hero.'
      })
    ])
    expect(data?.picks.map((p) => [p.emailId, p.subject])).toEqual([
      ['e1', 'Subject e1'],
      ['old', 'Older pick']
    ])
    expect(fake.asked).toContainEqual([
      'competitor_emails.limit',
      recentAdminEmails
    ])
    expect(fake.asked).toContainEqual(['inbox_mailboxes.eq', 'key', 'fake'])
  })

  it('is null when a read fails or there is no session', async () => {
    supabase.createClient.mockResolvedValue(null)
    expect(await competitorAdminData({})).toBeNull()
    for (const failing of [
      'inbox_mailboxes',
      'admin_followed_brands',
      'admin_inbox_senders',
      'competitor_emails',
      'competitor_best_picks',
      'inbox_messages',
      'competitor_captures'
    ]) {
      const all = answers()
      all[failing] = { data: null, error: { code: '42501' } }
      supabase.createClient.mockResolvedValue(client(all).db)
      expect(await competitorAdminData({}), failing).toBeNull()
    }
    // The read of picks older than the latest emails.
    const all = answers()
    all.picked_emails = { data: null, error: { code: '42501' } }
    const fake = client(all)
    const from = fake.db.from
    let emailReads = 0
    fake.db.from = (table: string) =>
      from(
        table === 'competitor_emails' && emailReads++ === 1
          ? 'picked_emails'
          : table
      )
    supabase.createClient.mockResolvedValue(fake.db)
    expect(await competitorAdminData({})).toBeNull()
  })
})
