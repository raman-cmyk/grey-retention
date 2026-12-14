import { beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
const mocks = vi.hoisted(() => ({ codes: vi.fn(), version: vi.fn() }))
vi.mock('./data', async (original) => ({
  ...(await original<typeof import('./data')>()),
  approvedCodes: mocks.codes,
  readVersion: mocks.version
}))
import { generateContent } from './brand-values'
import { compileTemplate, suggestSchema } from './compile'
import { monitorPlan, runPopupMonitor, type MonitorInput } from './monitor'
import { nineCardCss, nineCardHtml } from './samples/nine-card'

const now = new Date('2026-12-20T12:00:00Z')
const input = (extra: Partial<MonitorInput> = {}): MonitorInput => ({
  name: 'Sample Store · Card game · Dec 2026',
  signals: {
    publishedAt: '2026-12-10T00:00:00Z',
    viewsDay: 120,
    viewsRevision: 900,
    signupsRevision: 40
  },
  offerApproved: true,
  code: 'WELCOME20',
  welcome: { state: 'live', name: 'Welcome', ours: false },
  testRunning: false,
  grosChange: false,
  ...extra
})

describe('live monitoring rules (POP-AUTO-104)', () => {
  it('a healthy popup raises nothing and clears old alerts', () => {
    const plan = monitorPlan(input(), now)
    expect(plan.raise).toEqual([])
    expect(plan.resolve.sort()).toEqual(
      ['no_signups', 'not_showing', 'offer_ended', 'welcome_off'].sort()
    )
    expect(plan).toMatchObject({ pause: false, stopTest: false, revert: false })
  })

  it('no views for 24 hours: tells the owner how to fix it', () => {
    const plan = monitorPlan(
      input({ signals: { ...input().signals, viewsDay: 0 } }),
      now
    )
    expect(plan.raise).toEqual([
      expect.objectContaining({ kind: 'not_showing', action: 'none' })
    ])
    expect(plan.raise[0]!.message).toMatch(/isn’t showing on your store/)
    expect(plan.raise[0]!.message).toMatch(/Add this one line/)
    // Not yet a day live: nothing to say.
    expect(
      monitorPlan(
        input({
          signals: {
            ...input().signals,
            viewsDay: 0,
            publishedAt: '2026-12-20T00:00:00Z'
          }
        }),
        now
      ).raise
    ).toEqual([])
  })

  it('views but no sign-ups: stops the test, and puts back the version before GROS’s change', () => {
    const silent = {
      ...input().signals,
      viewsRevision: 400,
      signupsRevision: 0
    }
    const after = monitorPlan(
      input({ signals: silent, testRunning: true, grosChange: true }),
      now
    )
    expect(after).toMatchObject({ stopTest: true, revert: true })
    expect(after.raise[0]).toMatchObject({
      kind: 'no_signups',
      action: 'reverted'
    })
    const own = monitorPlan(input({ signals: silent }), now)
    expect(own).toMatchObject({ stopTest: false, revert: false })
    expect(own.raise[0]).toMatchObject({ kind: 'no_signups', action: 'none' })
    // Under the threshold: wait.
    expect(
      monitorPlan(input({ signals: { ...silent, viewsRevision: 299 } }), now)
        .raise
    ).toEqual([])
  })

  it('an offer that ended pauses the popup (and its test) first', () => {
    const plan = monitorPlan(
      input({ offerApproved: false, testRunning: true }),
      now
    )
    expect(plan).toMatchObject({ pause: true, stopTest: true, revert: false })
    expect(plan.raise).toEqual([
      expect.objectContaining({ kind: 'offer_ended', action: 'paused' })
    ])
    expect(plan.raise[0]!.message).toMatch(/WELCOME20 is no longer active/)
  })

  it('warns when the welcome email that sends the code is not on, and says nothing when unknown', () => {
    for (const welcome of [
      {
        state: 'draft' as const,
        name: 'GROS · Popup welcome (A)',
        flowId: 'F'
      },
      { state: 'off' as const, name: 'Welcome' },
      { state: 'missing' as const },
      { state: 'failed' as const, note: 'Locked.' }
    ])
      expect(monitorPlan(input({ welcome }), now).raise).toEqual([
        expect.objectContaining({ kind: 'welcome_off' })
      ])
    const unknown = monitorPlan(
      input({ welcome: { state: 'unknown', note: 'Not live.' } }),
      now
    )
    expect(unknown.raise).toEqual([])
    expect(unknown.resolve).not.toContain('welcome_off')
  })
})

// ------------------------------------------------------------------ runner

const first = compileTemplate({ html: nineCardHtml, css: nineCardCss })
const game = compileTemplate({
  html: nineCardHtml,
  css: nineCardCss,
  schema: suggestSchema(first.compiled)
}).compiled
const code = {
  id: '00000000-0000-4000-8000-00000000c020',
  code: 'WELCOME20',
  percent: 20
}
const content = {
  ...generateContent(
    game,
    {
      brandName: 'Sample Store',
      domain: 'shop.example.com',
      logo: null,
      colors: ['#2f5d46'],
      fonts: [],
      photos: [],
      codes: [code],
      maxDiscountPercent: 20,
      lists: []
    },
    { codeChoice: 'best' }
  ).content,
  list: { id: 'LstNews', name: 'Newsletter', optIn: 'double' as const },
  origins: ['https://shop.example.com']
}
const tenant = '00000000-0000-4000-8000-000000000101'
const popupId = '00000000-0000-4000-8000-000000000011'

type Row = Record<string, unknown>
function fakeDb(tables: Record<string, Row[]>, signals: Row) {
  const rpc = vi.fn(async (fn: string, _args?: Row) => {
    void _args
    if (fn === 'popup_monitor_signals') return { data: signals, error: null }
    return { data: true, error: null }
  })
  const from = (table: string) => {
    let rows = [...(tables[table] ?? [])]
    const chain: Record<string, unknown> = {
      select: () => chain,
      eq: (c: string, v: unknown) => {
        rows = rows.filter((r) => r[c] === v)
        return chain
      },
      order: () => chain,
      limit: () => chain,
      maybeSingle: async () => ({ data: rows[0] ?? null, error: null }),
      then: (resolve: (v: unknown) => unknown) =>
        resolve({ data: rows, error: null })
    }
    return chain
  }
  return { db: { rpc, from } as never, rpc }
}

const livePopup = (extra: Row = {}) => ({
  id: popupId,
  tenant_id: tenant,
  name: 'Spring popup',
  status: 'published',
  revision: 5,
  published_revision: 5,
  published_payload: {
    claimsDiscount: true,
    reward: { codeId: code.id, code: 'WELCOME20' }
  },
  content,
  template_id: 't1',
  template_version: 1,
  ...extra
})

beforeEach(() => {
  vi.clearAllMocks()
  mocks.codes.mockResolvedValue({ codes: [code], maxDiscountPercent: 20 })
  mocks.version.mockResolvedValue({ compiled: game })
})

describe('the monitor run', () => {
  it('pauses a popup whose code ended, stops its test and tells the team', async () => {
    mocks.codes.mockResolvedValue({ codes: [], maxDiscountPercent: 20 })
    const { db, rpc } = fakeDb(
      {
        brand_popups: [livePopup()],
        popup_tests: [
          { id: 'run1', popup_id: popupId, status: 'running', base_revision: 5 }
        ]
      },
      {
        publishedAt: '2026-12-10T00:00:00Z',
        viewsDay: 50,
        viewsRevision: 600,
        signupsRevision: 20
      }
    )
    const result = await runPopupMonitor(db, {
      deadline: Date.now() + 10_000,
      now
    })
    expect(result).toMatchObject({ checked: 1, alerts: 1, actions: 2 })
    expect(rpc).toHaveBeenCalledWith('pause_popup_for_safety', {
      t: tenant,
      popup: popupId
    })
    expect(rpc).toHaveBeenCalledWith(
      'finish_popup_test',
      expect.objectContaining({ test: 'run1', status: 'stopped' })
    )
    expect(rpc).toHaveBeenCalledWith(
      'raise_popup_alert',
      expect.objectContaining({
        alert_kind: 'offer_ended',
        alert_action: 'paused'
      })
    )
  })

  it('puts back the version before a GROS change that got no sign-ups, with its own payload', async () => {
    const before = {
      ...content,
      values: { ...content.values, heading: 'The version that worked' }
    }
    const { db, rpc } = fakeDb(
      {
        brand_popups: [livePopup()],
        popup_tests: [
          { id: 'won1', popup_id: popupId, status: 'won', base_revision: 4 }
        ],
        brand_popup_revisions: [
          {
            popup_id: popupId,
            revision: 4,
            content: before,
            template_version: 1
          }
        ]
      },
      {
        publishedAt: '2026-12-10T00:00:00Z',
        viewsDay: 50,
        viewsRevision: 450,
        signupsRevision: 0
      }
    )
    await runPopupMonitor(db, { deadline: Date.now() + 10_000, now })
    const call = rpc.mock.calls.find((c) => c[0] === 'revert_popup_revision')!
    const args = call[1] as unknown as {
      expected: number
      to_revision: number
      payload: { markup: string; reward: { code: string } }
    }
    expect(args.expected).toBe(5)
    expect(args.to_revision).toBe(4)
    expect(args.payload.markup).toContain('The version that worked')
    expect(args.payload.reward.code).toBe('WELCOME20')
    expect(rpc).toHaveBeenCalledWith(
      'raise_popup_alert',
      expect.objectContaining({
        alert_kind: 'no_signups',
        alert_action: 'reverted'
      })
    )
  })

  it('reads the welcome email only when the code goes by email, and resolves what cleared', async () => {
    const welcome = vi.fn(async () => ({
      state: 'live' as const,
      name: 'W',
      ours: true
    }))
    const { db, rpc } = fakeDb(
      { brand_popups: [livePopup()], popup_tests: [] },
      {
        publishedAt: '2026-12-10T00:00:00Z',
        viewsDay: 50,
        viewsRevision: 600,
        signupsRevision: 20
      }
    )
    const result = await runPopupMonitor(db, {
      deadline: Date.now() + 10_000,
      now,
      welcome
    })
    expect(result.alerts).toBe(0)
    expect(welcome).toHaveBeenCalledWith(expect.anything(), tenant, 'LstNews')
    expect(rpc).toHaveBeenCalledWith('resolve_popup_alerts', {
      popup: popupId,
      kinds: expect.arrayContaining([
        'offer_ended',
        'not_showing',
        'no_signups',
        'welcome_off'
      ])
    })
  })
})
