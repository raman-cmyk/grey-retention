import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const m = vi.hoisted(() => ({ client: vi.fn(), form: vi.fn() }))
vi.mock('@/features/popups/lists', () => ({ liveKlaviyoClient: m.client }))
vi.mock('@/features/popups/form-stats', () => ({
  readFormStats: m.form,
  keptFormStats: (
    _tenant: string,
    ids: string[],
    read: (ids: string[]) => unknown
  ) => read(ids)
}))
import { pageLinks } from './app-pages'
import { readPopupResults } from './popup-results'
import { maxChars } from './store-reads'

const now = Date.parse('2026-12-30T12:00:00Z')
const who = { tenant: 't1', timezone: 'UTC' }
type Row = Record<string, unknown>

const popup = (id: string, over: Row = {}): Row => ({
  id,
  public_id: `pub-${id}`,
  tenant_id: 't1',
  name: `Popup ${id}`,
  status: 'published',
  template_id: 'tpl',
  template_version: 1,
  content: { values: { heading: 'Ten off for you' } },
  revision: 3,
  published_revision: 3,
  published_at: '2026-12-10T10:00:00Z',
  installed_seen_at: '2026-12-10T11:00:00Z',
  updated_at: '2026-12-10T10:00:00Z',
  klaviyo_form_id: null,
  klaviyo_state: 'none',
  ...over
})
const signals = (over: Row = {}): Row => ({
  viewsDay: 40,
  viewsPrevDay: 38,
  viewsWeek: 280,
  everSeen: true,
  viewsRevision: 800,
  signupsRevision: 20,
  storeSeenAt: '2026-12-30T11:00:00Z',
  ...over
})

/** The database: what each command and table answers, and what was asked. */
function store(input: {
  popups?: Row[] | null
  signals?: (id: string) => Row | null
  tests?: Row[] | null
  alerts?: Row[] | null
}) {
  const asked: { what: string; args: unknown }[] = []
  const rows = input.popups === undefined ? [popup('a')] : input.popups
  const answer = (data: unknown) =>
    data === null ? { data: null, error: { code: 'X' } } : { data, error: null }
  const db = {
    rpc: async (fn: string, args: Row) => {
      asked.push({ what: fn, args })
      if (fn === 'need_popup_facts')
        return answer(rows && { keyRefused: false, popups: rows })
      const id = String(args.popup)
      if (fn === 'popup_worker_read') {
        const found = rows?.find((r) => r.id === id)
        return answer(
          found?.broken ? null : { popup: found, version: null, resting: {} }
        )
      }
      return answer(input.signals ? input.signals(id) : signals())
    },
    from: (table: string) => {
      const steps: unknown[] = []
      asked.push({ what: table, args: steps })
      const list = table === 'popup_tests' ? input.tests : input.alerts
      const chain: Row = {}
      for (const step of ['select', 'eq', 'in', 'order'])
        chain[step] = (...args: unknown[]) => {
          steps.push([step, ...args])
          return chain
        }
      chain.limit = async () => answer(list === undefined ? [] : list)
      return chain
    }
  }
  return { db: db as never, asked }
}
const read = async (input: Parameters<typeof store>[0]) =>
  (await readPopupResults(store(input).db, who, { now })) as {
    popups: Row[]
  } & Row

beforeEach(() => {
  vi.resetAllMocks()
  m.client.mockResolvedValue({ client: {} })
  m.form.mockResolvedValue(new Map())
})

describe('popups in Ask GROS (GROS-SMART-007)', () => {
  it('says if it is on, who saw it and who signed up, with the period', async () => {
    const report = await read({})
    expect(report.popups[0]).toMatchObject({
      id: 'a',
      name: 'Popup a',
      open: '/popups/a',
      state: 'Live: your store shows it',
      headline: 'Ten off for you',
      results: {
        period: 'since 2026-12-10, only the version that went live last',
        saw_it: 800,
        new_emails: 20,
        sign_up_rate: '2.5%'
      },
      visitors_last_24_hours: 40,
      visitors_the_7_days_before: 280
    })
    expect(report.popups[0]).not.toHaveProperty('needs_attention')
    expect(report).not.toHaveProperty('website_last_loaded_gros')
  })

  it('names the store in every read, because the worker sees all stores', async () => {
    const { db, asked } = store({ popups: [popup('a'), popup('b')] })
    await readPopupResults(db, who, { now })
    expect(asked).toHaveLength(7)
    for (const { what, args } of asked)
      if (Array.isArray(args))
        expect(args, what).toContainEqual(['eq', 'tenant_id', 't1'])
      else expect((args as Row).t, what).toBe('t1')
  })

  it('says what is wrong, and only the warnings of that popup', async () => {
    const report = await read({
      popups: [popup('a'), popup('b')],
      alerts: [{ popup_id: 'b', message: 'Its offer has ended.' }]
    })
    expect(report.popups[0]).not.toHaveProperty('needs_attention')
    expect(report.popups[1]!.needs_attention).toEqual(['Its offer has ended.'])
  })

  it('tells when the website last loaded GROS if nobody sees a live popup', async () => {
    const quiet = (over: Row) => () => signals({ viewsDay: 0, ...over })
    expect(
      (
        await read({
          signals: quiet({ everSeen: false, storeSeenAt: null })
        })
      ).website_last_loaded_gros
    ).toBe('never')
    expect(
      (await read({ signals: quiet({ storeSeenAt: '2026-12-20T09:00:00Z' }) }))
        .website_last_loaded_gros
    ).toBe('2026-12-20')
    // The page with the line gets a button.
    const found = await read({
      signals: quiet({ everSeen: false, storeSeenAt: null })
    })
    expect(
      pageLinks(
        ['/popups/a/ready?line=1'],
        [
          {
            tool: { name: 'popup_results', question: null, id: null },
            data: found
          }
        ]
      )
    ).toEqual([{ href: '/popups/a/ready?line=1', label: 'Open the GROS line' }])
    // On since five minutes after three weeks off: the store was not heard
    // from because nothing was on, not because the line is gone.
    expect(
      await read({
        popups: [popup('a', { published_at: '2026-12-30T11:55:00Z' })],
        signals: quiet({ storeSeenAt: '2026-12-09T09:00:00Z' })
      })
    ).not.toHaveProperty('website_last_loaded_gros')
    // Seen before through a line of its own: "never" would be wrong.
    expect(
      await read({ signals: quiet({ storeSeenAt: null }) })
    ).not.toHaveProperty('website_last_loaded_gros')
  })

  it('does not call a popup of one hour ago unseen', async () => {
    const [row] = (
      await read({
        popups: [popup('a', { published_at: '2026-12-30T11:00:00Z' })],
        signals: () =>
          signals({ viewsDay: 0, viewsRevision: 0, signupsRevision: 0 })
      })
    ).popups
    expect(row).not.toHaveProperty('visitors_last_24_hours')
    expect(row!.results).toMatchObject({ too_few_visitors_to_judge: true })
  })

  it('never turns a failed read into zero', async () => {
    const [row] = (await read({ signals: () => null, alerts: null })).popups
    expect(row!.results).toMatch(/unknown, not zero/)
    expect(row!.needs_attention).toMatch(/unknown, not zero/)
    const some = await read({
      popups: [popup('a'), popup('b', { broken: true })]
    })
    expect(some.popups).toHaveLength(1)
    expect(some.popups_not_read).toBe(1)
    await expect(read({ popups: null })).rejects.toThrow('popups_unavailable')
  })

  it('takes the numbers of Klaviyo for a popup that lives there', async () => {
    const popups = [
      popup('a', { klaviyo_form_id: 'F1', klaviyo_state: 'live' })
    ]
    const none = () => signals({ viewsRevision: 0, signupsRevision: 0 })
    m.form.mockResolvedValue(new Map([['F1', { views: 400, submissions: 8 }]]))
    const [row] = (await read({ popups, signals: none })).popups
    expect(row!.results).toEqual({
      period: 'last 30 days, counted by Klaviyo',
      saw_it: 400,
      new_emails: 8,
      sign_up_rate: '2%'
    })
    expect(row).not.toHaveProperty('visitors_last_24_hours')
    // Klaviyo is silent: our own zero is not the answer.
    m.form.mockResolvedValue(new Map())
    expect((await read({ popups, signals: none })).popups[0]!.results).toMatch(
      /unknown/
    )
    m.client.mockRejectedValue(new Error('no key'))
    expect((await read({ popups, signals: none })).popups[0]!.results).toMatch(
      /unknown/
    )
  })

  it('does not show unpublished words as what visitors see', async () => {
    const [row] = (await read({ popups: [popup('a', { revision: 4 })] })).popups
    expect(row!.state).toMatch(/unpublished changes/)
    expect(row).not.toHaveProperty('headline')
    expect(row).not.toHaveProperty('offer')
  })

  it('a draft has no results, and no popup at all is said plainly', async () => {
    const draft = popup('a', {
      status: 'draft',
      published_at: null,
      published_revision: null
    })
    const [row] = (await read({ popups: [draft] })).popups
    expect(row!.state).toBe('Draft: not on your website')
    expect(row).not.toHaveProperty('results')
    expect(await read({ popups: [] })).toMatchObject({
      popups: [],
      note: expect.stringMatching(/never say that he never made one/)
    })
  })

  it('names the running test and the ones that won', async () => {
    const test = (over: Row) => ({
      popup_id: 'a',
      area: 'headline',
      status: 'won',
      summary: 'A shorter headline',
      started_at: '2026-12-12T10:00:00Z',
      ended_at: '2026-12-20T10:00:00Z',
      ...over
    })
    const [row] = (
      await read({
        tests: [
          test({ status: 'running', ended_at: null }),
          test({}),
          test({ status: 'lost' }),
          test({ popup_id: 'other' })
        ]
      })
    ).popups
    expect(row!.testing_now).toMatchObject({
      change: 'A shorter headline',
      since: '2026-12-12'
    })
    expect(row!.tests_won).toEqual([
      expect.objectContaining({ ended: '2026-12-20' })
    ])
  })

  it('stays under the size limit and counts what it left out', async () => {
    const long = '😀'.repeat(400)
    const popups = Array.from({ length: 14 }, (_, i) =>
      popup(`p${i}`, { name: long })
    )
    const report = await read({
      popups,
      alerts: popups.flatMap((p) =>
        Array.from({ length: 3 }, () => ({ popup_id: p.id, message: long }))
      )
    })
    expect(JSON.stringify(report).length).toBeLessThanOrEqual(maxChars)
    expect(JSON.stringify(report)).not.toMatch(/\\ud[89a-f]/i)
    expect(Number(report.popups_left_out) + report.popups.length).toBe(14)
  })

  it('gives a button to the popup it read, and to no other', async () => {
    const data = await read({})
    const seen = [
      {
        tool: { name: 'popup_results' as const, question: null, id: null },
        data
      }
    ]
    expect(pageLinks(['/popups/a', '/popups/zzz'], seen)).toEqual([
      { href: '/popups/a', label: 'Open Popup a' }
    ])
  })

  it('does not tell a popup that is off as one that collected nothing (GROS-SMART-010)', async () => {
    const off = (over: Row = {}) =>
      popup('a', {
        status: 'paused',
        published_at: '2026-06-01T10:00:00Z',
        ...over
      })
    const none = () =>
      signals({
        viewsDay: 0,
        viewsWeek: 0,
        viewsRevision: 0,
        signupsRevision: 0
      })
    const [long] = (await read({ popups: [off()], signals: none })).popups
    expect(long!.results).toMatch(/never say that it collected nothing/)
    // Some of the last 30 days count: said until when.
    const [some] = (await read({ popups: [off()] })).popups
    expect(some!.results).toMatchObject({
      period:
        'since 2026-11-30, until it was turned off, only the version that went live last',
      new_emails: 20
    })
    // On all this time and still nobody: that zero is real.
    const [on] = (
      await read({ popups: [off({ status: 'published' })], signals: none })
    ).popups
    expect(on!.results).toMatchObject({ saw_it: 0, new_emails: 0 })
    expect((await read({})).note).toMatch(/total of all time/)
  })

  it('an off popup hides new words nobody saw and tells a failed read', async () => {
    const [row] = (
      await read({
        popups: [popup('a', { status: 'paused', revision: 4 })],
        alerts: null,
        tests: null
      })
    ).popups
    expect(row).not.toHaveProperty('headline')
    expect(row!.needs_attention).toMatch(/unknown/)
    expect(row!.tests).toMatch(/unknown/)
  })
})
