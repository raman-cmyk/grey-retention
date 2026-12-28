// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const mocks = vi.hoisted(() => ({
  context: vi.fn(),
  rpc: vi.fn(),
  managed: vi.fn(),
  shopper: vi.fn(),
  live: vi.fn(),
  addDiscountCode: vi.fn(),
  retireDiscountCode: vi.fn(),
  redirect: vi.fn((to: string) => {
    throw Object.assign(new Error('NEXT_REDIRECT'), { to })
  })
}))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('next/navigation', () => ({ redirect: mocks.redirect }))
vi.mock('@/features/auth/application/request-context', () => ({
  requireRequestContext: mocks.context
}))
vi.mock('@/lib/env/server', () => ({
  getServerEnvironment: () => ({ AUTH_MODE: 'supabase' })
}))
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({ rpc: mocks.rpc })
}))
vi.mock('./actions', () => ({
  addDiscountCode: mocks.addDiscountCode,
  retireDiscountCode: mocks.retireDiscountCode
}))
vi.mock('./source', async (original) => ({
  ...(await original<typeof import('./source')>()),
  SupabaseOfferSource: class {
    managed = mocks.managed
  }
}))
vi.mock('./page', () => ({ livePopupOffers: mocks.live }))
vi.mock('./plan', async (original) => ({
  ...(await original<typeof import('./plan')>()),
  readShopperOffers: mocks.shopper
}))

import { addOffer, removeOffer, saveOfferPlan } from './plan-actions'

const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`
const form = (values: Record<string, string>) => {
  const f = new FormData()
  for (const [k, v] of Object.entries(values)) f.set(k, v)
  return f
}
const base = {
  from: 'setup',
  percent: '15%',
  maxCost: '$8',
  limitRevision: '1',
  revision: '0',
  visitor: `offer:${id(3)}`,
  never: 'gift_cards'
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.context.mockResolvedValue({ tenantId: 't1', tenantRole: 'owner' })
  mocks.rpc.mockResolvedValue({ data: 1, error: null })
  mocks.live.mockResolvedValue([])
  mocks.managed.mockResolvedValue({
    maxDiscountPercent: 15,
    grossMarginPercent: null,
    marginFloorPercent: null,
    revision: 1,
    codes: [
      { id: id(1), code: 'TEN', percent: 10, expiresAt: null, ended: false }
    ]
  })
  mocks.shopper.mockResolvedValue({
    offers: [
      { id: id(3), kind: 'gift', label: 'Free sample', code: null, cost: 3 }
    ],
    plan: null
  })
})

describe('confirming the offers (POP-OFFER-202)', () => {
  it('saves everything in one command, then goes on', async () => {
    await expect(saveOfferPlan({}, form(base))).rejects.toMatchObject({
      to: '/setup'
    })
    expect(mocks.rpc).toHaveBeenCalledWith('save_offer_plan', {
      t: 't1',
      max_percent: 15,
      limit_revision: 1,
      max_cost: 8,
      never_discount: ['gift_cards'],
      visitor: 'offer',
      visitor_id: id(3),
      expected_revision: 0,
      groups: []
    })
    await expect(
      saveOfferPlan({}, form({ ...base, from: 'brand', visitor: 'none' }))
    ).rejects.toMatchObject({ to: '/brand?tab=offers' })
    expect(mocks.rpc).toHaveBeenLastCalledWith(
      'save_offer_plan',
      expect.objectContaining({ visitor: 'none', visitor_id: null })
    )
  })

  it('sends another offer for a group, and a big cart with its amount', async () => {
    await expect(
      saveOfferPlan(
        {},
        form({
          ...base,
          leaving: `code:${id(1)}`,
          // The same as a new visitor's is no other offer.
          bought: `offer:${id(3)}`,
          big_cart: `code:${id(1)}`,
          over: '$80'
        })
      )
    ).rejects.toMatchObject({ to: '/setup' })
    const ten = { kind: 'code', id: id(1) }
    expect(mocks.rpc.mock.lastCall![1].groups).toEqual([
      { group: 'big_cart', ...ten, over: 80 },
      { group: 'leaving', ...ten, over: null }
    ])
    // A big cart needs its amount; every offer stays inside the limits.
    expect(
      (await saveOfferPlan({}, form({ ...base, big_cart: `code:${id(1)}` })))
        .fields
    ).toHaveProperty('over')
    expect(
      (
        await saveOfferPlan(
          {},
          form({ ...base, percent: '5', leaving: `code:${id(1)}` })
        )
      ).fields
    ).toHaveProperty('leaving')
  })

  it('needs a choice, and one inside the limits', async () => {
    const without = { ...base, visitor: '' }
    expect(
      (await saveOfferPlan({}, form({ ...without, percent: 'x' }))).fields
    ).toEqual({
      percent: 'Enter a whole number from 0 to 100.',
      visitor: 'Choose what new visitors get, or No offer.'
    })
    expect(
      (await saveOfferPlan({}, form({ ...base, maxCost: '2' }))).fields
    ).toHaveProperty('visitor')
    expect(mocks.rpc).not.toHaveBeenCalled()
  })

  it('never gives a code the connected store does not know (SHOPIFY-ACCESS)', async () => {
    mocks.managed.mockResolvedValue({
      ...(await mocks.managed()),
      codes: [
        {
          id: id(1),
          code: 'TEN',
          percent: 10,
          expiresAt: null,
          ended: false,
          problem: 'missing'
        }
      ]
    })
    const { fields } = await saveOfferPlan(
      {},
      form({ ...base, visitor: `code:${id(1)}` })
    )
    expect(fields?.visitor).toBe(
      'That code cannot be used: Not found in Shopify. Choose another.'
    )
    expect(mocks.rpc).not.toHaveBeenCalled()
  })

  it('asks before GROS turns off a live popup above the new limit', async () => {
    mocks.live.mockResolvedValue([
      { id: id(9), name: 'Quiz', offerId: id(1), label: '10% off', groups: {} }
    ])
    const lower = { ...base, percent: '5' }
    expect((await saveOfferPlan({}, form(lower))).confirm).toMatch(
      /“Quiz” gives an offer above this limit/
    )
    expect(mocks.rpc).not.toHaveBeenCalled()
    await expect(
      saveOfferPlan({}, form({ ...lower, confirmed: 'yes' }))
    ).rejects.toMatchObject({ to: '/setup' })
    // Its code no longer works in the store: that is the reason given.
    const managed = await mocks.managed()
    mocks.managed.mockResolvedValue({
      ...managed,
      codes: [{ ...managed.codes[0], problem: 'missing' }]
    })
    expect((await saveOfferPlan({}, form(base))).confirm).toBe(
      'Your live popup “Quiz” gives a code that cannot be used: Not found in Shopify. GROS will turn it off.'
    )
  })

  it('is for the owner or an admin, and says a conflict plainly', async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { code: 'PT409' } })
    expect((await saveOfferPlan({}, form(base))).error).toMatch(
      /another window/
    )
    mocks.context.mockResolvedValue({ tenantId: 't1', tenantRole: 'staff' })
    for (const answer of [
      await saveOfferPlan({}, form(base)),
      await addOffer({}, form({ type: 'gift' })),
      await removeOffer('offer', id(3))
    ])
      expect(answer.error).toMatch(/Only the owner or an admin/)
  })
})

describe('adding and removing an offer', () => {
  it('adds a percent as a discount code, anything else with its cost', async () => {
    mocks.addDiscountCode.mockResolvedValue({ message: 'Added.' })
    expect(
      await addOffer({}, form({ type: 'percent', percent: '15', code: 'W15' }))
    ).toEqual({ added: { code: 'W15', label: '15% off' } })
    expect(
      await addOffer(
        {},
        form({ type: 'gift', label: 'Free sample', code: '', cost: '3' })
      )
    ).toEqual({ added: { code: null, label: 'Free sample' } })
    expect(mocks.rpc).toHaveBeenCalledWith('add_shopper_offer', {
      t: 't1',
      kind: 'gift',
      label: 'Free sample',
      code: null,
      cost: 3
    })
  })

  it('says each wrong field under it', async () => {
    const { fields } = await addOffer(
      {},
      form({ type: 'amount', label: '50% off', code: 'a b', cost: '' })
    )
    expect(Object.keys(fields!)).toEqual(['label', 'code', 'cost'])
    expect(fields!.label).toMatch(/choose Percent off/)
  })

  it('never removes what a live popup gives another group', async () => {
    mocks.live.mockResolvedValue([
      {
        id: id(9),
        name: 'Quiz',
        offerId: id(1),
        label: '10% off',
        groups: { leaving: id(3) }
      }
    ])
    expect((await removeOffer('offer', id(3))).error).toMatch(/“Quiz” gives/)
  })

  it('never removes what a live popup is giving', async () => {
    mocks.live.mockResolvedValue([
      {
        id: id(9),
        name: 'Quiz',
        offerId: id(3),
        label: 'Free sample',
        groups: {}
      }
    ])
    expect((await removeOffer('offer', id(3))).error).toMatch(/“Quiz” gives/)
    expect(mocks.rpc).not.toHaveBeenCalled()
    mocks.live.mockResolvedValue([])
    expect(await removeOffer('offer', id(3))).toEqual({ message: 'Removed.' })
  })
})
