// @vitest-environment node
import { beforeEach, expect, it, vi } from 'vitest'
import type { Ask } from '@/features/intelligence/passes'
import { winningIdeaLines } from './contract'

vi.mock('server-only', () => ({}))
const mocks = vi.hoisted(() => ({
  history: vi.fn(),
  dates: vi.fn(),
  catalog: vi.fn(),
  offers: vi.fn(),
  content: vi.fn(),
  bodies: vi.fn(),
  audiences: vi.fn()
}))
vi.mock('@/features/onboarding/history/read', () => ({
  readKlaviyoHistory: mocks.history
}))
vi.mock('@/features/holidays/key-dates', () => ({
  planningKeyDates: mocks.dates
}))
vi.mock('@/features/onboarding/catalog/read', () => ({
  listCatalog: mocks.catalog
}))
vi.mock('@/features/offers/source', async (original) => ({
  ...(await original<object>()),
  SupabaseOfferSource: class {
    managed = mocks.offers
  }
}))
vi.mock('@/lib/providers/klaviyo/history', async (original) => ({
  ...(await original<object>()),
  readMessageContent: mocks.content,
  readMessageBodies: mocks.bodies,
  readCampaignAudiences: mocks.audiences
}))
import { makeWinningIdeas, type MakeDeps } from './make'
import { readWinningIdeas } from './read'

const now = Date.parse('2027-01-10T12:00:00Z')
const sent = (id: string, name: string, orders: number) => ({
  id,
  campaignId: `C${id}`,
  name,
  subject: name,
  preview: null,
  sentAt: '2026-12-10T10:00:00Z',
  strategy: 'static',
  orders,
  revenue: orders * 40,
  revenuePerRecipient: 0.2,
  clickRate: 0.03,
  recipients: 5000
})

/** Just enough of the tables this feature reads and writes. */
function memory() {
  const tables: Record<string, Record<string, unknown>[]> = {
    winning_emails: [],
    winning_ideas: [],
    klaviyo_campaigns: [],
    products: [],
    brand_profiles: [{ tenant_id: 't', brand_name: 'Juniper' }]
  }
  const from = (name: string) => {
    const tests: ((row: Record<string, unknown>) => boolean)[] = []
    let change: Record<string, unknown> | null = null
    let single = false
    const run = () => {
      const rows = tables[name]!.filter((row) => tests.every((t) => t(row)))
      if (change) rows.forEach((row) => Object.assign(row, change))
      return { data: single ? (rows[0] ?? null) : rows, error: null }
    }
    const q = {
      select: () => q,
      limit: () => q,
      not: () => q,
      eq: (key: string, value: unknown) => {
        if (name !== 'products') tests.push((row) => row[key] === value)
        return q
      },
      in: (key: string, values: unknown[]) => {
        tests.push((row) => values.includes(row[key]))
        return q
      },
      or: (rule: string) => {
        const at = rule.split('lease_until.lt.')[1]!
        tests.push((row) => !row.lease_until || String(row.lease_until) < at)
        return q
      },
      update: (values: Record<string, unknown>) => {
        change = values
        return q
      },
      upsert: (
        values: Record<string, unknown> | Record<string, unknown>[],
        { onConflict, ignoreDuplicates }: Record<string, unknown>
      ) => {
        const keys = String(onConflict).split(',')
        for (const row of [values].flat()) {
          const old = tables[name]!.find((r) =>
            keys.every((k) => r[k] === row[k])
          )
          if (!old) tables[name]!.push({ lease_until: null, ...row })
          else if (!ignoreDuplicates) Object.assign(old, row)
        }
        return Promise.resolve({ error: null })
      },
      maybeSingle: () => {
        single = true
        return q
      },
      then: (ok: (value: unknown) => unknown) => Promise.resolve(run()).then(ok)
    }
    return q
  }
  return { tables, db: { from } as never }
}

const parts = (ref: string, element: string, more = {}) => ({
  ref,
  element,
  angle: 'Finding it feels like a game',
  layout: 'Headline, picture, button',
  structure: 'A tease, then the find',
  cta: 'One button that promises the find',
  needs: 'nothing',
  ...more
})
const idea = (ref: string, title: string | null, more = {}) => ({
  ref,
  title,
  how: title && 'Readers look for something in the email',
  date: null,
  product: null,
  needs: 'nothing',
  ...more
})
/** Answers each agent with its next answer, and keeps what it was asked. */
function asking(answers: Record<string, unknown[]>) {
  const calls: { agent: string; input: Record<string, unknown> }[] = []
  const ask = (async (def: { name: string }, input: never) => {
    calls.push({ agent: def.name, input })
    const content = answers[def.name]?.shift()
    return content
      ? { ok: true, content, provider: 'gemini', model: 'm' }
      : { ok: false, code: 'unavailable' }
  }) as unknown as Ask
  return { ask, calls }
}
const deps = (ask: Ask | null): MakeDeps => ({
  ask,
  source: async () => ({ kind: 'live', client: {} as never, currency: 'USD' }),
  now: () => now
})

beforeEach(() => {
  vi.useFakeTimers({ now, toFake: ['Date'] })
  mocks.history.mockResolvedValue({
    live: true,
    history: {
      currency: 'USD',
      timezone: 'UTC',
      audiences: [{ id: 'S1', name: 'Engaged 90 days' }],
      sent: [
        sent('A', 'Santa hid the code', 90),
        sent('B', 'Early Black Friday Gift Finder', 60)
      ]
    }
  })
  mocks.dates.mockResolvedValue({
    country: 'US',
    dates: [{ date: '2027-02-14', name: 'Valentine’s Day' }]
  })
  mocks.catalog.mockResolvedValue([
    { title: 'Honey Balm', featurable: true, stock: 5, bestsellerRank: 1 },
    { title: 'Pumpkin Soap', featurable: true, stock: 0, bestsellerRank: 2 }
  ])
  mocks.offers.mockResolvedValue({
    codes: [{ code: 'FROST', ended: true, expiresAt: null }]
  })
  mocks.content.mockResolvedValue({ templateId: 'T', channel: 'email' })
  mocks.bodies.mockResolvedValue({
    records: [{ html: '<p>Use code SANTA</p>', text: null }]
  })
  mocks.audiences.mockResolvedValue({
    records: [
      { campaignId: 'CA', included: ['S1'] },
      { campaignId: 'CB', included: ['gone'] }
    ]
  })
})

const good = () => ({
  'winning-email-reader': [
    {
      emails: [
        parts('E1', 'Hidden discount to find'),
        parts('E2', 'Gift finder by person')
      ]
    }
  ],
  'winning-idea-maker': [
    {
      ideas: [
        idea('W1', 'Valentine’s offer hunt', { date: 'D1' }),
        idea('W2', 'Valentine’s gift guide', { date: 'D1', product: 'P1' })
      ]
    }
  ]
})

it('turns past winners into ideas for the month and keeps them', async () => {
  const { db, tables } = memory()
  const { ask, calls } = asking(good())
  const made = await makeWinningIdeas(db, 't', '2027-02', deps(ask))
  expect(made.state).toBe('ready')
  expect(made.ideas.map((i) => [i.from.title, i.idea?.title])).toEqual([
    ['Santa hid the code', 'Valentine’s offer hunt'],
    ['Early Black Friday Gift Finder', 'Valentine’s gift guide']
  ])
  expect(made.ideas[0]).toMatchObject({
    audience: ['Engaged 90 days'],
    from: { orders: 90 },
    // Its words speak of an offer, so it needs one.
    idea: { event: 'Valentine’s Day', needs: 'offer' }
  })
  expect(made.ideas[1]).toMatchObject({
    audience: null,
    idea: { product: 'Honey Balm' }
  })
  // The idea maker never sees an old name, and no sold-out product.
  const asked = JSON.stringify(calls[1]!.input)
  expect(asked).not.toMatch(/santa|black friday|pumpkin/i)
  // Stored: read again without AI, for the page and for the planner.
  expect(await readWinningIdeas(db, 't', '2027-02')).toEqual(made)
  await makeWinningIdeas(db, 't', '2027-02', deps(ask))
  expect(calls).toHaveLength(2)
  expect(tables.winning_ideas![0]).toMatchObject({ lease_until: null })
})

it('asks once more for what still names the old moment, then leaves it out', async () => {
  const answers = good()
  answers['winning-idea-maker'] = [
    {
      ideas: [
        idea('W1', 'Santa’s offer hunt'),
        idea('W2', 'Cyber Monday gift guide')
      ]
    },
    {
      ideas: [
        idea('W1', 'Valentine’s offer hunt'),
        idea('W2', 'Another Cyber Monday')
      ]
    }
  ]
  const { ask, calls } = asking(answers)
  const made = await makeWinningIdeas(memory().db, 't', '2027-02', deps(ask))
  expect(made.ideas.map((i) => i.idea?.title ?? null)).toEqual([
    'Valentine’s offer hunt',
    null
  ])
  expect(calls.at(-1)!.input.fix).toEqual([
    { ref: 'W1', problem: 'It names the occasion “santa”.' },
    { ref: 'W2', problem: 'It names the occasion “cyber monday”.' }
  ])
})

it('does not keep parts with the code of the old email', async () => {
  const answers = good()
  answers['winning-email-reader'] = [0, 1].map(() => ({
    emails: [
      parts('E1', 'Hidden discount to find', { cta: 'Type SANTA to save' }),
      parts('E2', 'Gift finder by person')
    ]
  }))
  const { db, tables } = memory()
  await makeWinningIdeas(db, 't', '2027-02', deps(asking(answers).ask))
  expect(
    tables.winning_emails!.map((r) => [r.message_id, !!r.parts, r.tries])
  ).toEqual([
    ['A', false, 1],
    ['B', true, 0]
  ])
})

it('says so when the AI gives no answer, and blames no email', async () => {
  const { db, tables } = memory()
  expect(
    await makeWinningIdeas(db, 't', '2027-02', deps(asking({}).ask))
  ).toEqual({ state: 'unavailable', why: 'failed', ideas: [] })
  expect(tables.winning_emails).toEqual([])
  expect(tables.winning_ideas![0]).toMatchObject({ lease_until: null })
  expect(await makeWinningIdeas(db, 't', '2027-02', deps(null))).toMatchObject({
    why: 'ai_off'
  })
})

it('waits while another page makes them', async () => {
  const { db, tables } = memory()
  tables.winning_ideas!.push({
    tenant_id: 't',
    month: '2027-02',
    lease_until: '2027-01-10T12:01:00.000Z'
  })
  const { ask, calls } = asking(good())
  expect(await makeWinningIdeas(db, 't', '2027-02', deps(ask))).toEqual({
    state: 'waiting',
    ideas: []
  })
  expect(calls).toHaveLength(0)
})

it('drops a stored idea when its product sold out', async () => {
  const { db } = memory()
  await makeWinningIdeas(db, 't', '2027-02', deps(asking(good()).ask))
  mocks.catalog.mockResolvedValue([
    { title: 'Honey Balm', featurable: true, stock: 0, bestsellerRank: 1 }
  ])
  const read = await readWinningIdeas(db, 't', '2027-02')
  expect(read.ideas.map((i) => i.idea?.title ?? null)).toEqual([
    'Valentine’s offer hunt',
    null
  ])
})

it('tells GROS what to keep and never the old email', async () => {
  const made = await makeWinningIdeas(
    memory().db,
    't',
    '2027-02',
    deps(asking(good()).ask)
  )
  const lines = winningIdeaLines(made.ideas, ['A']).join('\n')
  expect(lines).toContain('Valentine’s offer hunt')
  expect(lines).toContain('Hidden discount to find')
  expect(lines).toContain('Only with an offer')
  expect(lines).not.toMatch(/santa|gift guide/i)
  // Nothing picked: GROS gets all that fit and chooses.
  const all = winningIdeaLines(made.ideas, []).join('\n')
  expect(all).toContain('Valentine’s offer hunt')
  expect(all).toContain('Valentine’s gift guide')
  expect(all).not.toMatch(/santa/i)
  expect(winningIdeaLines([], [])).toEqual([])
  // The longest answer still leaves room for the rest of his set up.
  const long = made.ideas.map((i) => ({
    ...i,
    angle: 'word '.repeat(40),
    layout: 'word '.repeat(60),
    structure: 'word '.repeat(60),
    cta: 'word '.repeat(40)
  }))
  expect(winningIdeaLines(long, ['A', 'B']).join('\n').length).toBeLessThan(
    1700
  )
})
