import { beforeEach, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
vi.mock('@/features/onboarding/catalog/read', () => ({
  listCatalog: async () => [{ title: 'Clay Mask' }]
}))
vi.mock('@/features/onboarding/history/read', () => ({
  readKlaviyoHistory: async () => ({ history: { currency: 'USD' } })
}))
vi.mock('@/features/ai/budget-ledger', () => ({
  SupabaseBudgetLedger: class {}
}))
vi.mock('@/features/klaviyo-push/live', () => ({ liveSource: vi.fn() }))
import type { ClientRequestContext } from '@/features/auth/domain/types'
import {
  klaviyoClient,
  type KlaviyoTransport
} from '@/lib/providers/klaviyo/client'
import { segmentCall, segmentProblem, prepareCampaignAudience } from './service'

const ctx = {
  kind: 'client',
  tenantId: '00000000-0000-4000-8000-000000000101',
  userId: '00000000-0000-4000-8000-000000000001',
  tenantRole: 'owner',
  timezone: 'America/New_York'
} as unknown as ClientRequestContext
const rpc = vi.fn()
const db = { rpc } as unknown as Parameters<typeof segmentCall>[2]
const metric = (id: string, name: string, integration: string) => ({
  type: 'metric',
  id,
  attributes: { name, integration: { name: integration } }
})
/** A Klaviyo that remembers the segments it made. */
let segments: { id: string; attributes: Record<string, unknown> }[]
let metrics: ReturnType<typeof metric>[]
let posts: number
const transport: KlaviyoTransport = async ({ method, url, body }) => {
  const at = new URL(url)
  const ok = (data: unknown) => ({
    status: 200,
    headers: {},
    body: JSON.stringify({ data, links: {} })
  })
  if (at.pathname.startsWith('/api/metrics')) return ok(metrics)
  if (method === 'POST') {
    posts++
    const row = {
      id: `Seg${segments.length + 1}`,
      // Klaviyo may write the same rules a little differently.
      attributes: {
        ...JSON.parse(body!.replaceAll('.000Z', '+00:00')).data.attributes,
        is_active: true
      }
    }
    segments.push(row)
    return ok(row)
  }
  if (at.pathname === '/api/segments') {
    return ok(segments)
  }
  const found = segments.find((s) => at.pathname.endsWith(`/${s.id}`))
  return ok({
    id: found?.id ?? 'Seg1',
    attributes: {
      ...found?.attributes,
      is_processing: false,
      profile_count: 42
    }
  })
}
const connect = async () => klaviyoClient('pk_' + 'a'.repeat(34), { transport })
const create = (more: object = {}) =>
  segmentCall(
    {
      op: 'create',
      channel: 'email',
      words: 'people who bought twice',
      segment: {
        name: 'Repeat buyers',
        include: [
          { kind: 'purchased', atLeast: 2, withinDays: null },
          { kind: 'engaged', action: 'opened_or_clicked', withinDays: 90 }
        ],
        exclude: []
      },
      ...more
    },
    ctx,
    db,
    { connect }
  )

beforeEach(() => {
  vi.stubEnv('KLAVIYO_WRITE_LOCK', 'unlocked')
  segments = []
  posts = 0
  metrics = [
    metric('Opn', 'Opened Email', 'Klaviyo'),
    metric('Clk', 'Clicked Email', 'Klaviyo'),
    metric('Ord', 'Placed Order', 'Shopify')
  ]
  rpc.mockReset().mockResolvedValue({ error: null })
})

it('reads his words into rules without touching Klaviyo', async () => {
  const ai = vi.fn(async () => ({
    ok: true,
    provider: 'anthropic',
    content: {
      name: 'Mask buyers',
      include: [{ kind: 'bought_product', products: ['Clay Mask'] }],
      exclude: [],
      left_out: null
    }
  }))
  const answer = await segmentCall(
    { op: 'describe', channel: 'email', words: 'bought the mask' },
    ctx,
    db,
    { ai: ai as never, now: () => new Date('2026-12-30T02:00:00Z') }
  )
  expect(answer).toMatchObject({
    proposal: { who: ['have bought Clay Mask'] }
  })
  const asked = JSON.parse(
    (ai.mock.calls as unknown as [{ request: { user: string } }][])[0]![0]
      .request.user
  )
  expect(asked).toMatchObject({
    today: '2026-12-29',
    channel: 'email',
    products: ['Clay Mask']
  })
  expect(posts).toBe(0)
})

it('makes the segment once, also when it is asked again', async () => {
  const made = { id: 'Seg1', label: 'Repeat buyers' }
  expect(await create()).toEqual({ made })
  expect(await create()).toEqual({ made })
  expect(posts).toBe(1)
  expect(rpc).toHaveBeenCalledWith(
    'save_described_segment',
    expect.objectContaining({
      p_segment: 'Seg1',
      p_name: made.label,
      p_channel: 'email'
    })
  )
})

it('gives another group of the same name its own number', async () => {
  await create()
  expect(
    await create({
      segment: {
        name: 'Repeat buyers',
        include: [{ kind: 'purchased', atLeast: 3, withinDays: null }],
        exclude: []
      }
    })
  ).toEqual({
    made: { id: 'Seg2', label: 'Repeat buyers 2' }
  })
})

it('never makes an email segment without its engaged rule', async () => {
  await create({
    segment: {
      name: 'Everyone',
      include: [{ kind: 'joined', withinDays: 30 }],
      exclude: []
    }
  })
  expect(JSON.stringify(segments[0])).toContain('"metric_id":"Opn"')
})

it('finds its own segment when Klaviyo writes the days differently', async () => {
  const christmas = {
    segment: {
      name: 'Christmas buyers',
      include: [
        { kind: 'purchased_between', from: '2026-12-20', to: '2026-12-27' }
      ],
      exclude: []
    }
  }
  await create(christmas)
  await create(christmas)
  expect(posts).toBe(1)
})

it('says so when the store has no such data, or writing is off', async () => {
  metrics = metrics.slice(0, 2)
  await expect(create()).rejects.toThrow('Placed Order')
  metrics.push(metric('Ord', 'Placed Order', 'Shopify'))
  vi.stubEnv('KLAVIYO_WRITE_LOCK', '')
  const error = await create().catch((e: unknown) => e)
  expect(segmentProblem(error)).toContain('switched off')
  expect(rpc).not.toHaveBeenCalled()
})

it('is for the owner, and counts the people', async () => {
  await expect(
    segmentCall(
      { op: 'people', id: 'Seg1' },
      { ...ctx, tenantRole: 'staff' } as never,
      db,
      { connect }
    )
  ).rejects.toThrow('owner')
  expect(
    await segmentCall({ op: 'people', id: 'Seg1' }, ctx, db, { connect })
  ).toEqual({ people: 42 })
})

it('finds people who left something in their cart (GROS-SMART-009)', async () => {
  const left = {
    segment: {
      name: 'Left a cart',
      include: [
        { kind: 'cart', withinDays: 30 },
        { kind: 'not_purchased', withinDays: 30 }
      ],
      exclude: []
    }
  }
  // A store that sends neither: said, and nothing is made.
  await expect(create(left)).rejects.toThrow('“Added to Cart” or “Started')
  expect(posts).toBe(0)
  // Shopify's own name for a checkout, without Added to Cart.
  metrics.push(metric('Chk', 'Checkout Started', 'Shopify'))
  await create(left)
  const made = JSON.stringify(segments[0])
  expect(made).toContain('"metric_id":"Chk"')
  // They did not buy, so GROS still asks for a reader.
  expect(made).toContain('"metric_id":"Opn"')
})

it('refuses a list too long to save before Klaviyo makes it', async () => {
  const products = Array.from({ length: 50 }, (_, i) =>
    `${i} `.padEnd(190, 'x')
  )
  const rule = { kind: 'bought_product', withinDays: null }
  await expect(
    create({
      segment: {
        name: 'Many',
        include: [
          { ...rule, products },
          { ...rule, products: products.map((p) => `y${p}`) }
        ],
        exclude: []
      }
    })
  ).rejects.toThrow('too many products')
  expect(posts).toBe(0)
})

it('reuses equivalent rules under a completely different name', async () => {
  await create()
  segments[0]!.attributes.name = 'Our loyal customers'
  expect(await create()).toEqual({
    made: { id: 'Seg1', label: 'Our loyal customers' }
  })
  expect(posts).toBe(1)
})

it('ten abandoned audience conversations create zero Klaviyo segments', async () => {
  const ai = vi.fn(async () => ({
    ok: true,
    provider: 'anthropic',
    content: {
      name: 'Mask buyers',
      include: [{ kind: 'bought_product', products: ['Clay Mask'] }],
      exclude: [{ kind: 'purchased', at_least: 1, within_days: 7 }],
      left_out: null
    }
  }))
  for (let n = 0; n < 10; n++) {
    const result = await segmentCall(
      {
        op: 'propose',
        channel: 'email',
        words: `Campaign idea ${n}: mask customers except orders in seven days`
      },
      ctx,
      db,
      { connect, ai: ai as never }
    )
    expect(result).toMatchObject({
      proposed: {
        id: 'gros:proposed-audience',
        people: null,
        proposal: { segment: { name: 'Mask buyers' } }
      }
    })
  }
  expect(ai).toHaveBeenCalledTimes(10)
  expect(posts).toBe(0)
  expect(segments).toHaveLength(0)
  expect(rpc).not.toHaveBeenCalled()
})

it('refuses creation when any audience page is unreadable', async () => {
  const bad = await connect()
  const call = bad.get.bind(bad)
  bad.get = async (path, scope) =>
    path.startsWith('/api/segments?')
      ? { data: [{ id: 'Bad' }], links: {} }
      : call(path, scope)
  await expect(
    segmentCall(
      {
        op: 'create',
        channel: 'email',
        words: 'repeat buyers',
        segment: {
          name: 'Repeat',
          include: [{ kind: 'purchased', atLeast: 2, withinDays: null }],
          exclude: []
        }
      },
      ctx,
      db,
      { connect: async () => bad }
    )
  ).rejects.toThrow('checked completely')
  expect(posts).toBe(0)
})

it('five authorized ideas with equivalent conditions prepare only one segment', async () => {
  for (let n = 0; n < 5; n++) {
    const answer = await prepareCampaignAudience(
      ctx,
      db,
      {
        words: `campaign idea ${n} for buyers`,
        segment: {
          name: `Idea ${n}`,
          include: [{ kind: 'purchased', atLeast: 2, withinDays: null }],
          exclude: []
        }
      },
      { connect }
    )
    expect(answer.id).toBe('Seg1')
  }
  expect(posts).toBe(1)
})

it('keeps exclusions on the prepared campaign instead of making a combined segment', async () => {
  await create({
    segment: {
      name: 'Product buyers',
      include: [
        { kind: 'bought_product', products: ['Clay Mask'], withinDays: null }
      ],
      exclude: []
    }
  })
  await create({
    segment: {
      name: 'Recent orders',
      include: [{ kind: 'purchased', atLeast: 1, withinDays: 7 }],
      exclude: []
    }
  })
  const proposal = {
    words: 'mask customers excluding orders in seven days',
    segment: {
      name: 'Campaign audience',
      include: [
        {
          kind: 'bought_product' as const,
          products: ['Clay Mask'],
          withinDays: null
        }
      ],
      exclude: [{ kind: 'purchased' as const, atLeast: 1, withinDays: 7 }]
    }
  }
  expect(await prepareCampaignAudience(ctx, db, proposal, { connect })).toEqual(
    { id: 'Seg1', label: 'Campaign audience', excluded: ['Seg2'] }
  )
  expect(posts).toBe(2)
  // A standalone segment caller cannot silently drop campaign exclusions.
  expect(await create({ segment: proposal.segment })).toMatchObject({
    made: { id: 'Seg3' }
  })
  expect(posts).toBe(3)
})

it('reports an audience estimate only from verified matching conditions', async () => {
  await create({
    segment: {
      name: 'Mask buyers',
      include: [
        { kind: 'bought_product', products: ['Clay Mask'], withinDays: null }
      ],
      exclude: []
    }
  })
  posts = 0
  const ai = vi.fn(async () => ({
    ok: true,
    provider: 'anthropic',
    content: {
      name: 'Another name',
      include: [{ kind: 'bought_product', products: ['Clay Mask'] }],
      exclude: [],
      left_out: null
    }
  }))
  const request = { op: 'propose', channel: 'email', words: 'mask customers' }
  expect(
    await segmentCall(request, ctx, db, { connect, ai: ai as never })
  ).toMatchObject({ proposed: { id: 'Seg1', people: 42 } })
  // A segment without the redundant eligibility condition can be reused for
  // sending, but its raw count may include unsubscribed people.
  const definition = segments[0]!.attributes.definition as {
    condition_groups: unknown[]
  }
  definition.condition_groups.shift()
  expect(
    await segmentCall(request, ctx, db, { connect, ai: ai as never })
  ).toMatchObject({ proposed: { id: 'Seg1', people: null } })
  expect(posts).toBe(0)
})
