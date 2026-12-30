// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
const mocks = vi.hoisted(() => ({
  enabled: vi.fn(() => true),
  catalog: vi.fn(),
  allowed: vi.fn(async (rows: unknown[]) => rows)
}))
vi.mock('@/features/inbox/observer-sheet', () => ({
  observerEnabled: mocks.enabled,
  observerSelection: () => ({ readCatalog: mocks.catalog })
}))
vi.mock('@/features/inbox/observer-access', () => ({
  observerAllowed: mocks.allowed
}))
import { exemplaryEmails } from './exemplary-read'

type Answer = { data: unknown; error: unknown }
const ok = (data: unknown): Answer => ({ data, error: null })
function client(answers: Record<string, Answer>) {
  const calls: { table: string; ops: unknown[][] }[] = []
  const db = {
    from(table: string) {
      const call = { table, ops: [] as unknown[][] }
      calls.push(call)
      const chain: Record<string, unknown> = {}
      for (const op of ['select', 'eq', 'in', 'is', 'order'])
        chain[op] = (...args: unknown[]) => {
          call.ops.push([op, ...args])
          return chain
        }
      chain.maybeSingle = async () => answers[table]
      chain.range = async (from: number, to: number) => {
        call.ops.push(['range', from, to])
        const answer = answers[table]
        return {
          ...answer,
          data: Array.isArray(answer.data)
            ? answer.data.slice(from, to + 1)
            : answer.data
        }
      }
      chain.then = (resolve: (v: unknown) => unknown) =>
        Promise.resolve(answers[table]).then(resolve)
      return chain
    },
    storage: { from: () => ({ createSignedUrls: async () => ok([]) }) }
  }
  return { db: db as never, calls }
}
const member = (synthetic: boolean | null = false, hidden: string[] = []) =>
  client({
    brand_profiles: ok(synthetic === null ? null : { synthetic }),
    competitor_hidden: ok(hidden.map((capture_id) => ({ capture_id })))
  })
const capture = (id: string, domain = `${id}.com`, synthetic = false) => ({
  id,
  domain,
  synthetic,
  brand_name: id
})
const email = (id: string, capture_id = 'approved', synthetic = false) => ({
  id,
  capture_id,
  synthetic,
  external_id: `msg:${id}`,
  inbox_message_id: id,
  subject: id,
  text_content: 'Example',
  safe_html: '<p>Example</p>',
  received_at: '2026-12-30T00:00:00Z',
  format_override: null,
  screenshot_path: null,
  labels_state: 'unlabelled',
  email_type: null
})
const originals = vi.fn(async (rows: readonly unknown[]) => {
  void rows
  return new Map()
})
afterEach(() => {
  vi.clearAllMocks()
  mocks.enabled.mockReturnValue(true)
  mocks.allowed.mockImplementation(async (rows: unknown[]) => rows)
})

describe('every Exemplary brand, independent of follows and niche', () => {
  it('requires a session-visible profile and Observer mode before any shared read', async () => {
    const service = client({})
    expect(
      await exemplaryEmails(member(null).db, service.db, 'tenant')
    ).toEqual([])
    mocks.enabled.mockReturnValue(false)
    expect(await exemplaryEmails(member().db, service.db, 'tenant')).toEqual([])
    expect(service.calls).toEqual([])
    expect(mocks.catalog).not.toHaveBeenCalled()
  })

  it('reads every approved brand across niches without following, and keeps older emails beyond the niche cap', async () => {
    mocks.catalog.mockResolvedValue({
      brands: [{ domain: 'approved.com' }, { domain: 'second.com' }],
      emails: []
    })
    const own = member()
    const service = client({
      competitor_captures: ok([
        capture('approved'),
        capture('second'),
        capture('unrated')
      ]),
      competitor_emails: ok([
        ...Array.from({ length: 510 }, (_, i) => email(String(i))),
        email('second-email', 'second')
      ])
    })
    const items = await exemplaryEmails(own.db, service.db, 'tenant', {
      originals
    })
    expect(items).toHaveLength(511)
    expect(new Set(items.map((i) => i.domain))).toEqual(
      new Set(['approved.com', 'second.com'])
    )
    expect(
      service.calls.find((c) => c.table === 'competitor_emails')?.ops
    ).toContainEqual(['in', 'capture_id', ['approved', 'second']])
    const reads = service.calls.filter((c) => c.table === 'competitor_emails')
    expect(reads).toHaveLength(2)
    expect(reads[1]?.ops).toContainEqual(['range', 500, 999])
    for (const read of reads) {
      expect(read.ops).toContainEqual(['eq', 'synthetic', false])
      expect(read.ops).toContainEqual(['is', 'removed_at', null])
    }
    for (const read of own.calls)
      expect(read.ops).toContainEqual(['eq', 'tenant_id', 'tenant'])
    expect(own.calls.some((c) => c.table === 'competitor_subscriptions')).toBe(
      false
    )
    expect(originals).toHaveBeenCalledOnce()
  })

  it('excludes hidden, unapproved, mixed sample and non-Observer originals before previews', async () => {
    const catalog = {
      brands: [{ domain: 'approved.com' }, { domain: 'hidden.com' }],
      emails: []
    }
    mocks.catalog.mockResolvedValue(catalog)
    mocks.allowed.mockImplementation(async (rows: unknown[]) =>
      (rows as { id: string }[]).filter((r) => r.id !== 'old-private')
    )
    const service = client({
      competitor_captures: ok([
        capture('approved'),
        capture('hidden'),
        capture('unrated'),
        capture('sample', 'sample.example', true)
      ]),
      competitor_emails: ok([
        email('good'),
        email('old-private'),
        email('hidden', 'hidden'),
        email('unrated', 'unrated'),
        email('mixed', 'approved', true),
        email('sample', 'sample', true)
      ])
    })
    expect(
      (
        await exemplaryEmails(member(false, ['hidden']).db, service.db, 't', {
          originals
        })
      ).map((i) => i.id)
    ).toEqual(['good'])
    expect(originals.mock.calls[0]?.[0]).toEqual([
      expect.objectContaining({ id: 'good' })
    ])
  })

  it('fails closed during a Sheet outage and honors a subsequent withdrawal', async () => {
    const service = client({})
    mocks.catalog.mockRejectedValueOnce(new Error('sheet down'))
    await expect(
      exemplaryEmails(member().db, service.db, 't', { originals })
    ).rejects.toThrow('sheet down')
    mocks.catalog.mockResolvedValueOnce({ brands: [], emails: [] })
    expect(
      await exemplaryEmails(member().db, service.db, 't', { originals })
    ).toEqual([])
    expect(service.calls).toEqual([])
    expect(originals).not.toHaveBeenCalled()
  })

  it('never sends real originals to a sample workspace', async () => {
    const service = client({
      competitor_captures: ok([
        capture('sample', 'sample.example', true),
        capture('real')
      ]),
      competitor_emails: ok([email('sample', 'sample', true), email('real')])
    })
    expect(
      (
        await exemplaryEmails(member(true).db, service.db, 't', { originals })
      ).map((i) => i.id)
    ).toEqual(['sample'])
    expect(mocks.catalog).not.toHaveBeenCalled()
  })
})
