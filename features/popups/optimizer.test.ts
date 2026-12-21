import { beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
const mocks = vi.hoisted(() => ({
  brand: vi.fn(),
  compiled: null as unknown,
  tables: {} as Record<string, Record<string, unknown>[]>,
  resting: {} as Record<string, string>,
  readFails: false
}))
// The workers' reads (service-only database functions), from the fake tables.
vi.mock('./data', async (original) => ({
  ...(await original<typeof import('./data')>()),
  readBrandInputs: mocks.brand,
  listLivePopups: async (_db: unknown, after: string | null) =>
    after
      ? []
      : (mocks.tables.brand_popups ?? [])
          .filter((r) => r.status === 'published')
          .map((r) => ({ id: r.id, tenant: r.tenant_id })),
  readWorkerPopup: async (_db: unknown, t: string, id: string) => {
    if (mocks.readFails) throw new Error('permission denied')
    const row = (mocks.tables.brand_popups ?? []).find(
      (r) => r.id === id && r.tenant_id === t
    )
    return row
      ? {
          popup: row,
          version: { compiled: mocks.compiled },
          resting: mocks.resting
        }
      : null
  }
}))
import { generateContent } from './brand-values'
import { compileTemplate, suggestSchema } from './compile'
import { runPopupOptimizer } from './optimizer'
import { nineCardCss, nineCardHtml } from './samples/nine-card'

const first = compileTemplate({ html: nineCardHtml, css: nineCardCss })
const game = compileTemplate({
  html: nineCardHtml,
  css: nineCardCss,
  schema: suggestSchema(first.compiled)
}).compiled
const clean = {
  hasText: false,
  textCoverage: 0,
  type: 'lifestyle' as const,
  hasBadgesOrArrows: false,
  hasWatermark: false,
  focalX: 0.5,
  focalY: 0.5
}
const photos = [
  {
    url: 'https://cdn.example.com/a.jpg',
    kind: 'lifestyle' as const,
    check: clean
  },
  {
    url: 'https://cdn.example.com/b.jpg',
    kind: 'lifestyle' as const,
    check: clean
  }
]
const brand = {
  brandName: 'Sample Store',
  domain: 'shop.example.com',
  logo: null,
  colors: ['#2f5d46'],
  fonts: [],
  photos,
  codes: [
    {
      id: '00000000-0000-4000-8000-00000000c020',
      code: 'WELCOME20',
      percent: 20
    }
  ],
  maxDiscountPercent: 20,
  lists: []
}
const content = {
  ...generateContent(game, brand, { codeChoice: 'best' }).content,
  list: { id: 'LstNews', name: 'Newsletter', optIn: 'double' as const },
  origins: ['https://shop.example.com']
}
const tenant = '00000000-0000-4000-8000-000000000101'
const popupId = '00000000-0000-4000-8000-000000000011'
const now = new Date('2026-12-20T00:00:00Z')

type Row = Record<string, unknown>
function fakeDb(tables: Record<string, Row[]>, counts: Row = {}) {
  mocks.tables = tables
  const rpc = vi.fn(async (fn: string, args: Row) => {
    if (fn === 'popup_test_counts') return { data: counts, error: null }
    if (fn === 'finish_popup_test') return { data: true, error: null }
    if (fn === 'start_popup_test') return { data: 'new-test', error: null }
    return { data: null, error: null, args }
  })
  const from = (table: string) => {
    let rows = [...(tables[table] ?? [])]
    const chain: Record<string, unknown> = {
      select: () => chain,
      eq: (c: string, v: unknown) => {
        rows = rows.filter((r) => r[c] === v)
        return chain
      },
      neq: (c: string, v: unknown) => {
        rows = rows.filter((r) => r[c] !== v)
        return chain
      },
      order: () => chain,
      limit: (n: number) => {
        rows = rows.slice(0, n)
        return chain
      },
      maybeSingle: async () => ({ data: rows[0] ?? null, error: null }),
      then: (resolve: (v: unknown) => unknown) =>
        resolve({ data: rows, error: null })
    }
    return chain
  }
  return { db: { rpc, from } as never, rpc }
}

const popupRow = (extra: Row = {}) => ({
  id: popupId,
  tenant_id: tenant,
  status: 'published',
  revision: 4,
  published_revision: 4,
  content,
  // Live with the code on screen (no welcome email on yet).
  published_payload: { success: { showCode: true } },
  template_id: 't1',
  template_version: 1,
  ...extra
})
const runningTest = (extra: Row = {}) => ({
  id: 'test-1',
  tenant_id: tenant,
  popup_id: popupId,
  area: 'headline',
  status: 'running',
  base_revision: 4,
  change: { values: { heading: 'Turn 3 cards for 20% off' } },
  started_at: '2026-12-10T00:00:00Z',
  ...extra
})

beforeEach(() => {
  vi.clearAllMocks()
  mocks.brand.mockResolvedValue(brand)
  mocks.compiled = game
  mocks.resting = {}
  mocks.readFails = false
})

describe('the self-optimizing loop (POP-AUTO-103)', () => {
  it('promotes a winning challenger as a new published version, changing only its field', async () => {
    const { db, rpc } = fakeDb(
      {
        popup_tests: [runningTest()],
        brand_popups: [popupRow()],
        tenants: [{ id: tenant, name: 'Sample Store', timezone: 'UTC' }]
      },
      { viewsA: 700, signupsA: 30, viewsB: 700, signupsB: 60 }
    )
    const result = await runPopupOptimizer(db, {
      deadline: Date.now() + 10_000,
      now
    })
    expect(result.promoted).toBe(1)
    const call = rpc.mock.calls.find((c) => c[0] === 'finish_popup_test')!
    const args = call[1] as Row & {
      content: typeof content
      payload: {
        reward: { code: string }
        list: { id: string }
        consentText: string
      }
    }
    expect(args.status).toBe('won')
    expect(args.content.values.heading).toBe('Turn 3 cards for 20% off')
    expect(args.content.offer).toEqual(content.offer)
    expect(args.content.list).toEqual(content.list)
    expect(args.content.values.consentText).toBe(content.values.consentText)
    expect(args.payload.reward.code).toBe('WELCOME20')
    expect(args.payload.list.id).toBe('LstNews')
    // The database counts the arms itself: no counts are sent.
    expect(args).not.toHaveProperty('counts')
    // The live delivery (code on screen) is kept; the saved choice too.
    expect((args.payload as unknown as { success: unknown }).success).toEqual({
      showCode: true
    })
    expect(args.content.success).toEqual(content.success)
  })

  it('changes nothing when a popup cannot be read this run (never “you changed it”)', async () => {
    mocks.readFails = true
    const { db, rpc } = fakeDb(
      {
        popup_tests: [runningTest()],
        brand_popups: [popupRow()],
        tenants: [{ id: tenant }]
      },
      { viewsA: 700, signupsA: 30, viewsB: 700, signupsB: 60 }
    )
    await runPopupOptimizer(db, { deadline: Date.now() + 10_000, now })
    expect(rpc.mock.calls.some((c) => c[0] === 'finish_popup_test')).toBe(false)
    expect(rpc.mock.calls.some((c) => c[0] === 'start_popup_test')).toBe(false)
  })

  it('keeps going while the test needs more data', async () => {
    const { db, rpc } = fakeDb(
      {
        popup_tests: [runningTest()],
        brand_popups: [popupRow()],
        tenants: [{ id: tenant }]
      },
      { viewsA: 100, signupsA: 3, viewsB: 100, signupsB: 6 }
    )
    const result = await runPopupOptimizer(db, {
      deadline: Date.now() + 10_000,
      now
    })
    expect(result.decided).toBe(0)
    expect(rpc.mock.calls.some((c) => c[0] === 'finish_popup_test')).toBe(false)
    // A test is running, so no second one starts.
    expect(rpc.mock.calls.some((c) => c[0] === 'start_popup_test')).toBe(false)
  })

  it('stops the test, keeping the owner’s version, when the owner changed the popup', async () => {
    const { db, rpc } = fakeDb({
      popup_tests: [runningTest()],
      brand_popups: [popupRow({ revision: 5 })],
      tenants: [{ id: tenant }]
    })
    await runPopupOptimizer(db, { deadline: Date.now() + 10_000, now })
    expect(rpc).toHaveBeenCalledWith(
      'finish_popup_test',
      expect.objectContaining({
        test: 'test-1',
        status: 'stopped',
        content: null
      })
    )
  })

  it('never promotes a change outside what GROS may change, even if it won', async () => {
    const { db, rpc } = fakeDb(
      {
        popup_tests: [
          runningTest({
            change: { values: { consentText: 'Changed consent' } }
          })
        ],
        brand_popups: [popupRow()],
        tenants: [{ id: tenant }]
      },
      { viewsA: 700, signupsA: 30, viewsB: 700, signupsB: 60 }
    )
    await runPopupOptimizer(db, { deadline: Date.now() + 10_000, now })
    expect(rpc).toHaveBeenCalledWith(
      'finish_popup_test',
      expect.objectContaining({ status: 'stopped', content: null })
    )
  })

  it('starts the next test in order, with the AI’s words for a headline', async () => {
    const write = vi.fn(async () => ({ heading: 'Flip 3 cards, get 20% off' }))
    const { db, rpc } = fakeDb({
      popup_tests: [],
      brand_popups: [popupRow()],
      tenants: [{ id: tenant }]
    })
    const result = await runPopupOptimizer(db, {
      deadline: Date.now() + 10_000,
      now,
      write
    })
    expect(result.started).toBe(1)
    expect(write).toHaveBeenCalledWith(
      expect.objectContaining({ area: 'headline', offer: '20% off' }),
      { tenantId: tenant, popupId }
    )
    const start = rpc.mock.calls.find(
      (c) => c[0] === 'start_popup_test'
    )![1] as Row & {
      challenger: { markup: string }
      change: unknown
    }
    expect(start).toMatchObject({
      t: tenant,
      popup: popupId,
      area: 'headline',
      base_revision: 4,
      change: { values: { heading: 'Flip 3 cards, get 20% off' } }
    })
    expect(start.challenger.markup).toContain('Flip 3 cards, get 20% off')
  })

  it('skips the AI’s words when they change the offer, rests that area, and tries the next (a photo)', async () => {
    const write = vi.fn(async () => ({ heading: 'Get 50% off now' }))
    const { db, rpc } = fakeDb({
      popup_tests: [],
      brand_popups: [popupRow()],
      tenants: [{ id: tenant }]
    })
    await runPopupOptimizer(db, { deadline: Date.now() + 10_000, now, write })
    expect(rpc).toHaveBeenCalledWith('rest_popup_test_area', {
      t: tenant,
      popup: popupId,
      area: 'headline'
    })
    expect(rpc).toHaveBeenCalledWith(
      'start_popup_test',
      expect.objectContaining({ area: 'photo' })
    )
    // The challenger keeps the live delivery: the code on screen.
    const start = rpc.mock.calls.find((c) => c[0] === 'start_popup_test')!
    expect(
      (start[1] as { challenger: { markup: string } }).challenger.markup
    ).not.toMatch(/Check your inbox/)
  })

  it('POP-IMG-101: never tests away a photo the owner picked', async () => {
    const write = vi.fn(async () => ({ heading: 'Get 50% off now' }))
    const { db, rpc } = fakeDb({
      popup_tests: [],
      brand_popups: [
        popupRow({
          content: {
            ...content,
            sources: { ...content.sources, image: 'owner' }
          }
        })
      ],
      tenants: [{ id: tenant }]
    })
    await runPopupOptimizer(db, { deadline: Date.now() + 10_000, now, write })
    expect(
      rpc.mock.calls.some(
        (c) =>
          c[0] === 'start_popup_test' &&
          (c[1] as { area: string }).area === 'photo'
      )
    ).toBe(false)
    // The next area that can run instead (timing).
    expect(rpc).toHaveBeenCalledWith(
      'start_popup_test',
      expect.objectContaining({ area: 'timing' })
    )
  })

  it('does not ask the AI again for a resting area', async () => {
    mocks.resting = { headline: '2026-12-21T00:00:00Z' }
    const write = vi.fn(async () => ({ heading: 'Flip 3 cards, get 20% off' }))
    const { db, rpc } = fakeDb({
      popup_tests: [],
      brand_popups: [popupRow()],
      tenants: [{ id: tenant }]
    })
    await runPopupOptimizer(db, { deadline: Date.now() + 10_000, now, write })
    expect(write).not.toHaveBeenCalled()
    expect(rpc).toHaveBeenCalledWith(
      'start_popup_test',
      expect.objectContaining({ area: 'photo' })
    )
  })

  it('rests a day after a test ends, and runs no AI without a writer', async () => {
    const { db, rpc } = fakeDb({
      popup_tests: [
        runningTest({
          status: 'lost',
          ended_at: '2026-12-19T12:00:00Z',
          area: 'photo'
        })
      ],
      brand_popups: [popupRow()],
      tenants: [{ id: tenant }]
    })
    await runPopupOptimizer(db, { deadline: Date.now() + 10_000, now })
    expect(rpc.mock.calls.some((c) => c[0] === 'start_popup_test')).toBe(false)
    const later = fakeDb({
      popup_tests: [
        runningTest({
          status: 'lost',
          ended_at: '2026-12-18T12:00:00Z',
          area: 'photo'
        })
      ],
      brand_popups: [popupRow()],
      tenants: [{ id: tenant }]
    })
    await runPopupOptimizer(later.db, { deadline: Date.now() + 10_000, now })
    // After the photo comes the button (AI, none here), then timing.
    expect(later.rpc).toHaveBeenCalledWith(
      'start_popup_test',
      expect.objectContaining({ area: 'timing' })
    )
  })
})
