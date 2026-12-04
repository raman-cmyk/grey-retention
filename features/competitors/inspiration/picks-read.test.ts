// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
const observer = vi.hoisted(() => ({
  enabled: vi.fn(() => false),
  allowed: vi.fn(async (rows: unknown[]) => rows)
}))
vi.mock('@/features/competitors/inbox/observer-sheet', () => ({
  observerEnabled: observer.enabled
}))
vi.mock('@/features/competitors/inbox/observer-access', () => ({
  observerAllowed: observer.allowed
}))
import { bestPicks, picksRead } from './picks-read'

afterEach(() => {
  vi.clearAllMocks()
  observer.enabled.mockReturnValue(false)
  observer.allowed.mockImplementation(async (rows: unknown[]) => rows)
})

type Answer = { data: unknown; error: { message: string } | null }
type Op = [string, ...unknown[]]

/** A client whose reads answer per table and record every step asked. */
function client(answers: Record<string, Answer>) {
  const calls: { table: string; ops: Op[] }[] = []
  const signed: string[][] = []
  const db = {
    from(table: string) {
      const call = { table, ops: [] as Op[] }
      calls.push(call)
      const chain: Record<string, unknown> = {}
      for (const op of ['select', 'eq', 'in', 'is', 'order', 'limit'])
        chain[op] = (...args: unknown[]) => {
          call.ops.push([op, ...args])
          return chain
        }
      chain.maybeSingle = async () => answers[table]
      chain.then = (resolve: (v: unknown) => unknown) =>
        Promise.resolve(answers[table]).then(resolve)
      return chain
    },
    storage: {
      from: () => ({
        createSignedUrls: async (paths: string[]) => {
          signed.push(paths)
          return {
            data: paths.map((path) => ({
              path,
              signedUrl: `https://signed.example/${path}`,
              error: null
            })),
            error: null
          }
        }
      })
    }
  }
  return { db: db as never, calls, signed }
}

const ok = (data: unknown): Answer => ({ data, error: null })
const email = (
  id: string,
  capture: string,
  synthetic: boolean,
  over: Record<string, unknown> = {}
) => ({
  id,
  capture_id: capture,
  external_id: `msg:${id}`,
  inbox_message_id: null,
  subject: `Subject ${id}`,
  text_content: 'Hello',
  safe_html: '<p>Hello</p>',
  received_at: '2026-11-20T10:00:00Z',
  synthetic,
  screenshot_path: null,
  screenshot_width: null,
  screenshot_height: null,
  format_override: null,
  ...over
})

/** The member's own reads: its kind and the brands it hid. */
const member = (synthetic: boolean | null, hidden: string[] = []) =>
  client({
    brand_profiles: ok(synthetic === null ? null : { synthetic }),
    competitor_hidden: ok(hidden.map((capture_id) => ({ capture_id })))
  })

const picks = ok([
  {
    email_id: 'e-far',
    note: 'A countdown that does not shout.',
    picked_at: '2026-12-03T10:00:00Z'
  },
  {
    email_id: 'e-near',
    note: 'One offer, one button.',
    picked_at: '2026-12-02T10:00:00Z'
  },
  { email_id: 'e-hidden', note: 'Clear.', picked_at: '2026-12-01T10:00:00Z' },
  { email_id: 'e-mixed', note: 'Clear.', picked_at: '2026-11-30T10:00:00Z' }
])
const captures = ok([
  { id: 'far', domain: 'far.example', brand_name: 'Far Co', synthetic: true },
  { id: 'near', domain: 'near.example', brand_name: null, synthetic: true },
  { id: 'hid', domain: 'hid.example', brand_name: 'Hid', synthetic: true },
  // A brand whose name says real, carrying a sample email.
  { id: 'mixed', domain: 'mixed.com', brand_name: 'Mixed', synthetic: true }
])

describe('bestPicks (GROS-INS-003)', () => {
  it('shows a sample store the sample picks it may see, brands near it first, each with why', async () => {
    const own = member(true, ['hid'])
    const server = client({
      competitor_best_picks: picks,
      competitor_emails: ok([
        email('e-far', 'far', true, {
          screenshot_path: 'shots/far.png',
          format_override: 'text'
        }),
        email('e-near', 'near', true),
        email('e-hidden', 'hid', true),
        email('e-mixed', 'mixed', true)
      ]),
      competitor_captures: captures
    })
    const items = await bestPicks(
      own.db,
      server.db,
      'tenant-1',
      new Set(['near.example'])
    )
    expect(items.map((i) => [i.id, i.from, i.note])).toEqual([
      ['e-near', 'near.example', 'One offer, one button.'],
      ['e-far', 'Far Co', 'A countdown that does not shout.']
    ])
    expect(
      items.every((i) => i.tab === 'best' && i.source === 'competitor')
    ).toBe(true)
    // The team's correction wins over the rule.
    expect(items[1]?.format).toBe('text')
    expect(items[1]?.screenshot?.url).toBe(
      'https://signed.example/shots/far.png'
    )
    expect(server.signed).toEqual([['shots/far.png']])
    // The member's own rows are read for its own workspace.
    for (const table of ['brand_profiles', 'competitor_hidden'])
      expect(own.calls.find((c) => c.table === table)?.ops).toContainEqual([
        'eq',
        'tenant_id',
        'tenant-1'
      ])
    const read = server.calls.find((c) => c.table === 'competitor_best_picks')!
    expect(read.ops).toContainEqual(['limit', picksRead])
    const emails = server.calls.find((c) => c.table === 'competitor_emails')!
    // Never a removed email, never the other kind.
    expect(emails.ops).toContainEqual(['is', 'removed_at', null])
    expect(emails.ops).toContainEqual(['eq', 'synthetic', true])
    expect(observer.allowed).toHaveBeenCalledOnce()
  })

  it('shows a real store real picks only with the Observer source on, as Observer allows them', async () => {
    const off = client({})
    expect(
      await bestPicks(member(false).db, off.db, 'tenant-1', new Set())
    ).toEqual([])
    expect(off.calls).toEqual([])
    observer.enabled.mockReturnValue(true)
    observer.allowed.mockImplementation(async (rows: unknown[]) =>
      (rows as { id: string }[]).filter((r) => r.id !== 'e-unrated')
    )
    const server = client({
      competitor_best_picks: ok([
        {
          email_id: 'e-real',
          note: 'Clear.',
          picked_at: '2026-12-03T10:00:00Z'
        },
        {
          email_id: 'e-unrated',
          note: 'Clear.',
          picked_at: '2026-12-02T10:00:00Z'
        }
      ]),
      competitor_emails: ok([
        email('e-real', 'real', false),
        email('e-unrated', 'real', false)
      ]),
      competitor_captures: ok([
        { id: 'real', domain: 'real.com', brand_name: 'Real', synthetic: false }
      ])
    })
    const items = await bestPicks(member(false).db, server.db, 't', new Set())
    expect(items.map((i) => i.id)).toEqual(['e-real'])
    expect(
      server.calls.find((c) => c.table === 'competitor_emails')!.ops
    ).toContainEqual(['eq', 'synthetic', false])
  })

  it('shows nothing before the store’s kind is known, and fails when a read fails', async () => {
    const server = client({})
    expect(await bestPicks(member(null).db, server.db, 't', new Set())).toEqual(
      []
    )
    expect(server.calls).toEqual([])
    await expect(
      bestPicks(
        member(true).db,
        client({
          competitor_best_picks: { data: null, error: { message: 'down' } }
        }).db,
        't',
        new Set()
      )
    ).rejects.toMatchObject({ message: 'down' })
    const hiddenDown = client({
      brand_profiles: ok({ synthetic: true }),
      competitor_hidden: { data: null, error: { message: 'hidden down' } }
    })
    await expect(
      bestPicks(hiddenDown.db, client({}).db, 't', new Set())
    ).rejects.toMatchObject({ message: 'hidden down' })
  })
})
