import { beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
const mocks = vi.hoisted(() => ({
  codes: vi.fn(),
  compiled: null as unknown,
  tables: {} as Record<string, Record<string, unknown>[]>,
  readFails: false,
  photos: vi.fn()
}))
// The workers' reads (service-only database functions), from fake tables.
vi.mock('./data', async (original) => ({
  ...(await original<typeof import('./data')>()),
  approvedCodesOrNull: mocks.codes,
  readPhotoCandidates: mocks.photos,
  listLivePopups: async (_db: unknown, after: string | null) =>
    after
      ? []
      : (mocks.tables.brand_popups ?? []).map((r) => ({
          id: r.id,
          tenant: r.tenant_id
        })),
  readWorkerPopup: async (_db: unknown, t: string, id: string) => {
    if (mocks.readFails) throw new Error('permission denied')
    const row = (mocks.tables.brand_popups ?? []).find(
      (r) => r.id === id && r.tenant_id === t
    )
    return row
      ? { popup: row, version: { compiled: mocks.compiled }, resting: {} }
      : null
  }
}))
import { generateContent } from './brand-values'
import { compileTemplate, suggestSchema } from './compile'
import { monitorPlan, runPopupMonitor, type MonitorInput } from './monitor'
import { nineCardCss, nineCardHtml } from './samples/nine-card'

const now = new Date('2026-12-20T12:00:00Z')
const healthy = {
  publishedAt: '2026-12-10T00:00:00Z',
  viewsDay: 120,
  viewsPrevDay: 110,
  viewsWeek: 800,
  everSeen: true,
  viewsRevision: 900,
  signupsRevision: 40,
  storeSeenAt: '2026-12-20T11:00:00Z'
}
const input = (extra: Partial<MonitorInput> = {}): MonitorInput => ({
  name: 'Sample Store · Card game · Dec 2026',
  signals: healthy,
  offer: 'ok',
  code: 'WELCOME20',
  welcome: 'live',
  emailDelivery: true,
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
    expect(plan).toMatchObject({
      pause: false,
      stopTest: false,
      revert: false,
      codeOnScreen: false
    })
  })

  it('an offer that could not be read changes nothing this run', () => {
    const plan = monitorPlan(
      input({ offer: 'unknown', testRunning: true }),
      now
    )
    expect(plan).toMatchObject({
      raise: [],
      resolve: [],
      pause: false,
      stopTest: false
    })
  })

  it('never seen a day after going live: the line is probably not in the theme', () => {
    const quiet = {
      ...healthy,
      viewsDay: 0,
      viewsPrevDay: 0,
      viewsWeek: 0,
      everSeen: false,
      storeSeenAt: null,
      publishedAt: '2026-12-19T10:00:00Z'
    }
    const plan = monitorPlan(input({ signals: quiet }), now)
    expect(plan.raise).toEqual([
      expect.objectContaining({ kind: 'not_showing', needs: null })
    ])
    expect(plan.raise[0]!.done.message).toMatch(/isn’t showing on your store/)
    expect(plan.raise[0]!.done.message).toMatch(/Add this one line/)
    // The store loads the line: the popup's own rules hide it.
    const seen = monitorPlan(
      input({ signals: { ...quiet, storeSeenAt: '2026-12-20T11:00:00Z' } }),
      now
    )
    expect(seen.raise[0]!.done.message).toMatch(/loads the GROS line/)
    // Not yet a day live: nothing to say.
    expect(
      monitorPlan(
        input({ signals: { ...quiet, publishedAt: '2026-12-20T00:00:00Z' } }),
        now
      ).raise
    ).toEqual([])
  })

  it('a quiet day on a low-traffic store is no alarm; two quiet days are', () => {
    const lowTraffic = {
      ...healthy,
      viewsDay: 0,
      viewsPrevDay: 3,
      viewsWeek: 14,
      everSeen: true
    }
    expect(monitorPlan(input({ signals: lowTraffic }), now).raise).toEqual([])
    expect(
      monitorPlan(input({ signals: { ...lowTraffic, viewsPrevDay: 0 } }), now)
        .raise
    ).toEqual([expect.objectContaining({ kind: 'not_showing' })])
    // A store that normally has views: one quiet day is enough.
    expect(
      monitorPlan(input({ signals: { ...lowTraffic, viewsWeek: 70 } }), now)
        .raise
    ).toEqual([expect.objectContaining({ kind: 'not_showing' })])
  })

  it('views but no sign-ups: stops the test, and puts back the version before GROS’s change', () => {
    const silent = { ...healthy, viewsRevision: 400, signupsRevision: 0 }
    const after = monitorPlan(
      input({ signals: silent, testRunning: true, grosChange: true }),
      now
    )
    expect(after).toMatchObject({ stopTest: true, revert: true })
    expect(after.raise[0]).toMatchObject({
      kind: 'no_signups',
      needs: 'revert',
      done: { action: 'reverted' },
      notDone: { action: 'none' }
    })
    const own = monitorPlan(input({ signals: silent }), now)
    expect(own).toMatchObject({ stopTest: false, revert: false })
    expect(own.raise[0]).toMatchObject({
      kind: 'no_signups',
      needs: null,
      done: { action: 'none' }
    })
    expect(
      monitorPlan(input({ signals: { ...silent, viewsRevision: 299 } }), now)
        .raise
    ).toEqual([])
  })

  it('an offer that ended pauses the popup (and its test) first', () => {
    const plan = monitorPlan(input({ offer: 'ended', testRunning: true }), now)
    expect(plan).toMatchObject({ pause: true, stopTest: true, revert: false })
    expect(plan.raise).toEqual([
      expect.objectContaining({
        kind: 'offer_ended',
        needs: 'pause',
        done: expect.objectContaining({ action: 'paused' })
      })
    ])
    expect(plan.raise[0]!.done.message).toMatch(
      /WELCOME20 has ended, is above your limit, or does not work in your store/
    )
    expect(plan.raise[0]!.notDone.message).toMatch(/could not pause/)
  })

  it('GROS’s welcome email off in Klaviyo: the code goes back on screen, and the owner is told', () => {
    const off = monitorPlan(input({ welcome: 'off' }), now)
    expect(off.codeOnScreen).toBe(true)
    expect(off.raise).toEqual([
      expect.objectContaining({
        kind: 'welcome_off',
        needs: 'codeOnScreen',
        done: expect.objectContaining({ action: 'code_on_screen' })
      })
    ])
    // Already on screen, not GROS's, or not read: nothing to do.
    for (const extra of [
      { welcome: 'off' as const, emailDelivery: false },
      { welcome: 'none' as const },
      { welcome: 'unknown' as const }
    ]) {
      const plan = monitorPlan(input(extra), now)
      expect(plan.raise).toEqual([])
      expect(plan.codeOnScreen).toBe(false)
      expect(plan.resolve).not.toContain('welcome_off')
    }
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
function fakeDb(
  tables: Record<string, Row[]>,
  signals: Row,
  answers: Record<string, unknown> = {}
) {
  mocks.tables = tables
  const rpc = vi.fn(async (fn: string, _args?: Row) => {
    void _args
    if (fn === 'popup_monitor_signals') return { data: signals, error: null }
    if (fn in answers) return { data: answers[fn], error: null }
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
    reward: { codeId: code.id, code: 'WELCOME20' },
    list: { id: 'LstNews' }
  },
  content,
  template_id: 't1',
  template_version: 1,
  ...extra
})

const signalsOf = (extra: Row = {}) => ({ ...healthy, ...extra })

beforeEach(() => {
  vi.clearAllMocks()
  mocks.codes.mockResolvedValue({ codes: [code], maxDiscountPercent: 20 })
  mocks.compiled = game
  mocks.readFails = false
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
      signalsOf()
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

  it('pauses it also when only another group’s offer ended (POP-OFFER-202)', async () => {
    const popup = livePopup()
    const run = async (codeId: string) => {
      const { db, rpc } = fakeDb(
        {
          brand_popups: [
            livePopup({
              published_payload: {
                ...popup.published_payload,
                groups: { leaving: { reward: { codeId, code: 'STAY10' } } }
              }
            })
          ]
        },
        signalsOf()
      )
      await runPopupMonitor(db, { deadline: Date.now() + 10_000, now })
      return rpc
    }
    expect(
      await run('00000000-0000-4000-8000-00000000dead')
    ).toHaveBeenCalledWith(
      'raise_popup_alert',
      expect.objectContaining({
        alert_kind: 'offer_ended',
        words: expect.stringContaining('STAY10')
      })
    )
    expect(await run(code.id)).not.toHaveBeenCalledWith(
      'pause_popup_for_safety',
      expect.anything()
    )
  })

  it('says only what was done: a pause the database refused is not reported as done', async () => {
    mocks.codes.mockResolvedValue({ codes: [], maxDiscountPercent: 20 })
    const { db, rpc } = fakeDb(
      { brand_popups: [livePopup()], popup_tests: [] },
      signalsOf(),
      { pause_popup_for_safety: false }
    )
    const result = await runPopupMonitor(db, {
      deadline: Date.now() + 10_000,
      now
    })
    expect(result.actions).toBe(0)
    const raised = rpc.mock.calls.find((c) => c[0] === 'raise_popup_alert')!
    expect(raised[1]).toMatchObject({
      alert_kind: 'offer_ended',
      alert_action: 'none'
    })
    expect(String((raised[1] as Row).words)).toMatch(/could not pause/)
  })

  it('never pauses when the codes could not be read, nor when the popup could not be read', async () => {
    mocks.codes.mockResolvedValue(null)
    const { db, rpc } = fakeDb(
      { brand_popups: [livePopup()], popup_tests: [] },
      signalsOf()
    )
    await runPopupMonitor(db, { deadline: Date.now() + 10_000, now })
    expect(rpc.mock.calls.map((c) => c[0])).toEqual(['popup_monitor_signals'])
    mocks.readFails = true
    const other = fakeDb(
      { brand_popups: [livePopup()], popup_tests: [] },
      signalsOf()
    )
    expect(
      await runPopupMonitor(other.db, { deadline: Date.now() + 10_000, now })
    ).toMatchObject({ checked: 0, actions: 0 })
    expect(other.rpc).not.toHaveBeenCalled()
  })

  it('puts back the version before a GROS change that got no sign-ups, keeping the live delivery', async () => {
    const before = {
      ...content,
      values: { ...content.values, heading: 'The version that worked' }
    }
    const { db, rpc } = fakeDb(
      {
        brand_popups: [
          livePopup({
            published_payload: {
              ...livePopup().published_payload,
              success: { showCode: true }
            }
          })
        ],
        popup_tests: [
          { id: 'won1', popup_id: popupId, status: 'won', base_revision: 4 }
        ]
      },
      signalsOf({ viewsRevision: 450, signupsRevision: 0 }),
      { popup_worker_revision: { content: before, templateVersion: 1 } }
    )
    await runPopupMonitor(db, { deadline: Date.now() + 10_000, now })
    expect(rpc).toHaveBeenCalledWith('popup_worker_revision', {
      t: tenant,
      popup: popupId,
      revision: 4
    })
    const call = rpc.mock.calls.find((c) => c[0] === 'revert_popup_revision')!
    const args = call[1] as unknown as {
      expected: number
      to_revision: number
      payload: {
        markup: string
        reward: { code: string }
        success: unknown
      }
    }
    expect(args.expected).toBe(5)
    expect(args.to_revision).toBe(4)
    expect(args.payload.markup).toContain('The version that worked')
    expect(args.payload.reward.code).toBe('WELCOME20')
    expect(args.payload.success).toEqual({ showCode: true })
    expect(rpc).toHaveBeenCalledWith(
      'raise_popup_alert',
      expect.objectContaining({
        alert_kind: 'no_signups',
        alert_action: 'reverted'
      })
    )
  })

  it('checks GROS’s welcome email by list and code, and shows the code on screen when it was turned off', async () => {
    const welcome = vi.fn(async () => 'off' as const)
    const { db, rpc } = fakeDb(
      {
        brand_popups: [
          livePopup({
            published_payload: {
              ...livePopup().published_payload,
              success: { showCode: false }
            }
          })
        ],
        popup_tests: []
      },
      signalsOf()
    )
    const result = await runPopupMonitor(db, {
      deadline: Date.now() + 10_000,
      now,
      welcome
    })
    expect(welcome).toHaveBeenCalledWith(
      expect.anything(),
      tenant,
      'LstNews',
      'WELCOME20'
    )
    const shown = rpc.mock.calls.find(
      (c) => c[0] === 'show_popup_code_on_screen'
    )!
    expect(shown[1]).toMatchObject({
      t: tenant,
      popup: popupId,
      expected: 5,
      payload: { success: { showCode: true }, reward: { code: 'WELCOME20' } }
    })
    expect(result.actions).toBe(1)
    expect(rpc).toHaveBeenCalledWith(
      'raise_popup_alert',
      expect.objectContaining({
        alert_kind: 'welcome_off',
        alert_action: 'code_on_screen'
      })
    )
  })

  it('never publishes the owner’s unpublished edits: with edits since, it only tells', async () => {
    const welcome = vi.fn(async () => 'off' as const)
    const { db, rpc } = fakeDb(
      {
        brand_popups: [
          livePopup({
            revision: 6,
            published_payload: {
              ...livePopup().published_payload,
              success: { showCode: false }
            }
          })
        ],
        popup_tests: []
      },
      signalsOf()
    )
    await runPopupMonitor(db, {
      deadline: Date.now() + 10_000,
      now,
      welcome
    })
    expect(
      rpc.mock.calls.some((c) => c[0] === 'show_popup_code_on_screen')
    ).toBe(false)
    expect(rpc).toHaveBeenCalledWith(
      'raise_popup_alert',
      expect.objectContaining({
        alert_kind: 'welcome_off',
        alert_action: 'none'
      })
    )
  })

  it('resolves what cleared when the welcome email is on', async () => {
    const welcome = vi.fn(async () => 'live' as const)
    const { db, rpc } = fakeDb(
      { brand_popups: [livePopup()], popup_tests: [] },
      signalsOf()
    )
    const result = await runPopupMonitor(db, {
      deadline: Date.now() + 10_000,
      now,
      welcome
    })
    expect(result.alerts).toBe(0)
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

describe('a live popup’s photo found to have words (POP-IMG-101)', () => {
  const a = 'https://cdn.example.com/a.jpg'
  const b = 'https://cdn.example.com/b.jpg'
  const words = {
    hasText: true,
    textCoverage: 0.3,
    type: 'infographic' as const,
    hasBadgesOrArrows: true,
    hasWatermark: false,
    focalX: 0.5,
    focalY: 0.5
  }
  const fallbackContent = {
    ...content,
    values: { ...content.values, image: a },
    sources: { ...content.sources, image: 'photo_library' },
    imageUnchecked: { url: a }
  }
  const showing = (extra: Row = {}) =>
    livePopup({
      content: fallbackContent,
      published_payload: {
        ...livePopup().published_payload,
        markup: `<div class="gros-root"><img src="${a}"></div>`
      },
      ...extra
    })
  const library = () =>
    mocks.photos.mockResolvedValue([
      { url: a, kind: 'product', source: 'catalog', check: words },
      { url: b, kind: 'product', source: 'catalog' }
    ])

  it('puts the next photo live in its place, changing only the picture, then goes on with the other checks', async () => {
    library()
    const { db, rpc } = fakeDb(
      { brand_popups: [showing()], popup_tests: [] },
      signalsOf()
    )
    const result = await runPopupMonitor(db, {
      deadline: Date.now() + 10_000,
      now
    })
    const call = rpc.mock.calls.find((c) => c[0] === 'swap_popup_photo')!
    const args = call[1] as unknown as {
      expected: number
      content: { values: { image: string }; imageUnchecked: unknown }
      payload: { markup: string; reward: { code: string } }
    }
    expect(args.expected).toBe(5)
    expect(args.content.values.image).toBe(b)
    expect(args.content.imageUnchecked).toEqual({ url: b })
    expect(args.payload.markup).toContain(b)
    expect(args.payload.reward.code).toBe('WELCOME20')
    expect(result.actions).toBeGreaterThanOrEqual(1)
    // The same run still checks the popup's signals.
    expect(rpc).toHaveBeenCalledWith(
      'popup_monitor_signals',
      expect.objectContaining({ popup: popupId })
    )
  })

  it('with the owner’s unsaved edits, swaps what visitors see from the live version', async () => {
    library()
    const { db, rpc } = fakeDb(
      {
        brand_popups: [
          showing({
            revision: 6,
            content: {
              ...content,
              values: { ...content.values, heading: 'My edits' }
            }
          })
        ],
        popup_tests: []
      },
      signalsOf(),
      {
        popup_worker_revision: { content: fallbackContent, templateVersion: 1 }
      }
    )
    await runPopupMonitor(db, { deadline: Date.now() + 10_000, now })
    expect(rpc).toHaveBeenCalledWith('popup_worker_revision', {
      t: tenant,
      popup: popupId,
      revision: 5
    })
    const call = rpc.mock.calls.find((c) => c[0] === 'swap_popup_photo')!
    expect(call[1]).toMatchObject({
      expected: 5,
      content: { values: { image: b, heading: content.values.heading } }
    })
  })

  it('never swaps the owner’s own photo: tells him instead', async () => {
    library()
    const own = {
      ...fallbackContent,
      sources: { ...fallbackContent.sources, image: 'owner' }
    }
    const { db, rpc } = fakeDb(
      { brand_popups: [showing({ content: own })], popup_tests: [] },
      signalsOf()
    )
    await runPopupMonitor(db, { deadline: Date.now() + 10_000, now })
    expect(rpc.mock.calls.some((x) => x[0] === 'swap_popup_photo')).toBe(false)
    expect(rpc).toHaveBeenCalledWith(
      'raise_popup_alert',
      expect.objectContaining({ alert_kind: 'photo_text' })
    )
  })

  it('leaves a fallback still waiting for its check alone', async () => {
    mocks.photos.mockResolvedValue([
      { url: a, kind: 'product', source: 'catalog' },
      { url: b, kind: 'product', source: 'catalog' }
    ])
    const { db, rpc } = fakeDb(
      { brand_popups: [showing()], popup_tests: [] },
      signalsOf()
    )
    await runPopupMonitor(db, { deadline: Date.now() + 10_000, now })
    expect(rpc.mock.calls.some((x) => x[0] === 'swap_popup_photo')).toBe(false)
    expect(
      rpc.mock.calls.some(
        (x) =>
          x[0] === 'raise_popup_alert' &&
          (x[1] as Row).alert_kind === 'photo_text'
      )
    ).toBe(false)
  })
})
