import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
const auth = vi.hoisted(() => ({ requireRequestContext: vi.fn() }))
const supabase = vi.hoisted(() => ({ createClient: vi.fn() }))
const env = vi.hoisted(() => ({ values: { AUTH_MODE: 'supabase' } }))
vi.mock('@/features/auth/application/request-context', () => auth)
vi.mock('@/lib/supabase/server', () => supabase)
vi.mock('@/lib/env/server', () => ({ getServerEnvironment: () => env.values }))

const shopify = vi.hoisted(() => ({ checkCode: vi.fn() }))
vi.mock('@/features/shopify/check', () => shopify)
const making = vi.hoisted(() => ({ makeStoreCode: vi.fn() }))
vi.mock('@/features/shopify/make-code', () => making)
const managed = vi.hoisted(() => vi.fn())
vi.mock('./source', () => ({
  SupabaseOfferSource: class {
    managed = managed
  }
}))
vi.mock('@/lib/supabase/service', () => ({ createServiceClient: () => ({}) }))

import { revalidatePath } from 'next/cache'
import {
  addDiscountCode,
  makeDiscountCode,
  retireDiscountCode,
  saveMarginFloor,
  saveMaxDiscount
} from './actions'

const tenant = '00000000-0000-4000-8000-000000000101'
const codeId = '00000000-0000-4000-8000-0000000000c1'
const form = (values: Record<string, string>) => {
  const data = new FormData()
  for (const [k, v] of Object.entries(values)) data.set(k, v)
  return data
}
let rpc: ReturnType<typeof vi.fn>
const signedInAs = (tenantRole: string) =>
  auth.requireRequestContext.mockResolvedValue({
    tenantId: tenant,
    tenantRole,
    timezone: 'Asia/Kathmandu'
  })
const fail = (code: string, message = '') =>
  rpc.mockResolvedValueOnce({ data: null, error: { code, message } })
beforeEach(() => {
  env.values = { AUTH_MODE: 'supabase' }
  signedInAs('owner')
  rpc = vi.fn(async () => ({ data: null, error: null }))
  supabase.createClient.mockResolvedValue({ rpc })
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.clearAllMocks()
})

describe('makeDiscountCode (OFFER-CODES-001)', () => {
  const offers = {
    maxDiscountPercent: 20,
    grossMarginPercent: null,
    marginFloorPercent: null,
    revision: 1,
    codes: [] as object[]
  }
  const values = { code: 'SPRING15', percent: '15', expires: '' }
  const make = (over: Partial<typeof values> = {}) =>
    makeDiscountCode({}, form({ ...values, ...over }))
  beforeEach(() => {
    managed.mockResolvedValue(offers)
    making.makeStoreCode.mockResolvedValue(null)
  })
  it('makes the code in the store, then saves it', async () => {
    expect(await make({ expires: '2099-01-31' })).toEqual({
      message: 'SPRING15 works in your store now: 15% off.'
    })
    expect(making.makeStoreCode).toHaveBeenCalledWith({}, tenant, {
      code: 'SPRING15',
      percent: 15,
      endsAt: '2099-01-31T18:14:59.000Z'
    })
    expect(rpc).toHaveBeenCalledWith('add_discount_code', {
      t: tenant,
      code: 'SPRING15',
      percent: 15,
      expires_at: '2099-01-31T18:14:59.000Z'
    })
  })
  it('asks the store nothing for a member, or for what is not allowed', async () => {
    signedInAs('staff')
    expect((await make()).error).toMatch(/Only the owner or an admin/)
    signedInAs('admin')
    expect((await make({ percent: '25' })).error).toMatch(
      /The most you allow is 20% off/
    )
    // The margin floor counts too: 50/40 allows 16% off.
    managed.mockResolvedValue({
      ...offers,
      grossMarginPercent: 50,
      marginFloorPercent: 40
    })
    expect((await make({ percent: '18' })).error).toMatch(/is 16% off/)
    managed.mockResolvedValue({ ...offers, maxDiscountPercent: null })
    expect((await make()).error).toMatch(/You allow no discounts yet/)
    managed.mockResolvedValue(null)
    expect((await make()).error).toMatch(/could not be read/)
    managed.mockResolvedValue({
      ...offers,
      codes: [{ code: 'spring15', percent: 10, expiresAt: null, ended: false }]
    })
    expect((await make()).error).toMatch(/already in your list/)
    expect((await make({ expires: '2020-01-01' })).error).toMatch(/has passed/)
    expect((await make({ code: 'A B' })).error).toMatch(/Name the code/)
    expect(making.makeStoreCode).not.toHaveBeenCalled()
  })
  it('saves nothing when the store did not make it', async () => {
    making.makeStoreCode.mockResolvedValue('Shopify did not answer clearly.')
    expect(await make()).toEqual({ error: 'Shopify did not answer clearly.' })
    expect(rpc).not.toHaveBeenCalled()
  })
  it('makes a listed code the store does not have, without saving it again', async () => {
    managed.mockResolvedValue({
      ...offers,
      codes: [
        {
          code: 'SPRING15',
          percent: 15,
          expiresAt: null,
          ended: false,
          problem: 'missing'
        }
      ]
    })
    expect((await make()).message).toMatch(/works in your store now/)
    expect(rpc).not.toHaveBeenCalled()
  })
  it('is honest when the code is made but not saved', async () => {
    fail('XX000')
    expect((await make()).error).toMatch(/works in your store now, but/)
    // Another press at the same moment saved it.
    fail('PT409')
    expect((await make()).message).toMatch(/works in your store now/)
  })
})

describe('saveMarginFloor (owner pick #39)', () => {
  it('saves the margin and the floor with the revision the page read, and says what it allows', async () => {
    expect(
      await saveMarginFloor(
        {},
        form({ margin: '60', floor: '30', revision: '3' })
      )
    ).toEqual({
      message:
        'Saved. A sale keeps at least 30% margin, so emails offer at most 42% off (or less, if your biggest discount is lower).'
    })
    expect(rpc).toHaveBeenCalledWith('set_margin_floor', {
      t: tenant,
      gross_margin: 60,
      margin_floor: 30,
      expected_revision: 3
    })
    expect(revalidatePath).toHaveBeenCalledWith('/settings')
  })

  it('removes the floor when both are empty', async () => {
    expect(
      await saveMarginFloor({}, form({ margin: '', floor: ' ', revision: '4' }))
    ).toEqual({ message: 'Removed. Only your biggest discount limits offers.' })
    expect(rpc).toHaveBeenCalledWith('set_margin_floor', {
      t: tenant,
      gross_margin: null,
      margin_floor: null,
      expected_revision: 4
    })
  })

  it('checks both numbers before saving, never calling the database', async () => {
    for (const [margin, floor, words] of [
      ['60', '', /Enter both percents/],
      ['', '30', /Enter both percents/],
      ['0', '0', /from 1 to 99/],
      ['100', '30', /from 1 to 99/],
      ['60', '60', /below your usual margin of 60%/],
      ['60', '70', /below your usual margin of 60%/],
      ['60.5', '30', /whole percents/],
      ['-5', '3', /whole percents/],
      ['sixty', '30', /whole percents/]
    ] as const)
      expect(
        (await saveMarginFloor({}, form({ margin, floor, revision: '0' })))
          .error
      ).toMatch(words)
    expect(
      (
        await saveMarginFloor(
          {},
          form({ margin: '60', floor: '30', revision: 'x' })
        )
      ).error
    ).toMatch(/Reload/)
    expect(rpc).not.toHaveBeenCalled()
  })

  it('lets admins save, refuses staff and the demo, and explains the database’s answers', async () => {
    signedInAs('staff')
    expect(
      (
        await saveMarginFloor(
          {},
          form({ margin: '60', floor: '30', revision: '0' })
        )
      ).error
    ).toMatch(/owner or an admin/)
    expect(rpc).not.toHaveBeenCalled()
    signedInAs('admin')
    rpc.mockResolvedValueOnce({
      data: null,
      error: { code: 'PT409', details: 'no_offer_limits' }
    })
    expect(
      (
        await saveMarginFloor(
          {},
          form({ margin: '60', floor: '30', revision: '0' })
        )
      ).error
    ).toBe('Save your biggest discount first.')
    fail('PT409')
    expect(
      (
        await saveMarginFloor(
          {},
          form({ margin: '60', floor: '30', revision: '0' })
        )
      ).error
    ).toMatch(/changed in another window/)
    fail('23514')
    expect(
      (
        await saveMarginFloor(
          {},
          form({ margin: '60', floor: '30', revision: '0' })
        )
      ).error
    ).toMatch(/below your usual margin/)
    fail('42501')
    expect(
      (
        await saveMarginFloor(
          {},
          form({ margin: '60', floor: '30', revision: '0' })
        )
      ).error
    ).toMatch(/owner or an admin/)
    fail('XX000')
    expect(
      (
        await saveMarginFloor(
          {},
          form({ margin: '60', floor: '30', revision: '0' })
        )
      ).error
    ).toMatch(/Nothing was changed/)
    expect(revalidatePath).not.toHaveBeenCalled()
    signedInAs('owner')
    env.values = { AUTH_MODE: 'demo' }
    expect(
      (
        await saveMarginFloor(
          {},
          form({ margin: '60', floor: '30', revision: '0' })
        )
      ).error
    ).toMatch(/sign in again/)
  })
})

describe('saveMaxDiscount', () => {
  it('saves with the revision the page read', async () => {
    expect(
      await saveMaxDiscount({}, form({ percent: '20', revision: '3' }))
    ).toEqual({
      message: 'Saved. New emails offer at most 20% off.'
    })
    expect(rpc).toHaveBeenCalledWith('set_max_discount', {
      t: tenant,
      percent: 20,
      expected_revision: 3
    })
    expect(revalidatePath).toHaveBeenCalledWith('/settings')
    expect(
      (await saveMaxDiscount({}, form({ percent: '0', revision: '4' }))).message
    ).toMatch(/not offer a discount/)
  })

  it('lets admins save, and refuses staff and the demo without calling the database', async () => {
    signedInAs('admin')
    expect(
      (await saveMaxDiscount({}, form({ percent: '10', revision: '0' })))
        .message
    ).toBeDefined()
    rpc.mockClear()
    signedInAs('staff')
    expect(
      (await saveMaxDiscount({}, form({ percent: '10', revision: '0' }))).error
    ).toMatch(/owner or an admin/)
    signedInAs('owner')
    env.values = { AUTH_MODE: 'demo' }
    expect(
      (await saveMaxDiscount({}, form({ percent: '10', revision: '0' }))).error
    ).toMatch(/sign in again/)
    expect(rpc).not.toHaveBeenCalled()
  })

  it('checks the number before saving and explains a stale page', async () => {
    for (const percent of ['101', '-1', '12.5', ''])
      expect(
        (await saveMaxDiscount({}, form({ percent, revision: '0' }))).error
      ).toMatch(/0 to 100/)
    expect(
      (await saveMaxDiscount({}, form({ percent: '5', revision: 'x' }))).error
    ).toMatch(/Reload/)
    expect(rpc).not.toHaveBeenCalled()
    fail('PT409')
    expect(
      (await saveMaxDiscount({}, form({ percent: '5', revision: '1' }))).error
    ).toMatch(/another window/)
  })
})

describe('addDiscountCode', () => {
  it('adds a code ending at the end of the day in the brand timezone', async () => {
    expect(
      await addDiscountCode(
        {},
        form({ code: ' CANDLE10 ', percent: '10', expires: '2026-12-31' })
      )
    ).toEqual({ message: 'Added CANDLE10. Agents can use it in new emails.' })
    expect(rpc).toHaveBeenCalledWith('add_discount_code', {
      t: tenant,
      code: 'CANDLE10',
      percent: 10,
      expires_at: '2026-12-31T18:14:59.000Z'
    })
    await addDiscountCode(
      {},
      form({ code: 'WELCOME15', percent: '15', expires: '' })
    )
    expect(rpc).toHaveBeenLastCalledWith(
      'add_discount_code',
      expect.objectContaining({ expires_at: null })
    )
  })

  it('refuses bad input before the database', async () => {
    expect(
      (await addDiscountCode({}, form({ code: 'BAD CODE', percent: '10' })))
        .error
    ).toMatch(/exactly as it works/)
    expect(
      (await addDiscountCode({}, form({ code: 'OK10', percent: '0' }))).error
    ).toMatch(/1 to 100/)
    expect(
      (
        await addDiscountCode(
          {},
          form({ code: 'OK10', percent: '10', expires: '2026-02-30' })
        )
      ).error
    ).toMatch(/valid end date/)
    signedInAs('staff')
    expect(
      (await addDiscountCode({}, form({ code: 'OK10', percent: '10' }))).error
    ).toMatch(/owner or an admin/)
    expect(rpc).not.toHaveBeenCalled()
  })

  it('says at once when the connected store does not let it work', async () => {
    const add = async () =>
      (await addDiscountCode({}, form({ code: 'SAVE20', percent: '20' })))
        .message
    // Not connected to anything: Shopify is not asked.
    expect(await add()).toBe('Added SAVE20. Agents can use it in new emails.')
    expect(shopify.checkCode).not.toHaveBeenCalled()
    vi.stubEnv('SHOPIFY_MODE', 'live')
    for (const [said, words] of [
      [{ state: 'missing', percent: null }, 'no such code'],
      [{ state: 'ended', percent: 20 }, 'has ended'],
      [{ state: 'other', percent: null }, 'not a plain percent off'],
      [{ state: 'active', percent: 15 }, 'gives 15% off, not 20%'],
      [{ state: 'scheduled', percent: 20 }, 'starts later'],
      [{ state: 'active', percent: 20 }, 'Agents can use it'],
      [{ state: 'active', percent: null }, 'Agents can use it'],
      // Shopify away: the code is added all the same, and it says so.
      ['failed', 'Shopify did not answer about it just now']
    ] as const) {
      shopify.checkCode.mockResolvedValueOnce(said)
      expect(await add()).toContain(words)
    }
    // No store connected: nothing to say about one.
    shopify.checkCode.mockResolvedValueOnce('none')
    expect(await add()).toBe('Added SAVE20. Agents can use it in new emails.')
  })

  it('explains a duplicate, too many codes and a past end date', async () => {
    fail('PT409', 'Code already added')
    expect(
      (await addDiscountCode({}, form({ code: 'WELCOME15', percent: '15' })))
        .error
    ).toBe('WELCOME15 is already in your list.')
    rpc.mockResolvedValueOnce({
      data: null,
      error: {
        code: 'PT409',
        message: 'Too many codes',
        details: 'too_many_codes'
      }
    })
    expect(
      (await addDiscountCode({}, form({ code: 'MORE5', percent: '5' }))).error
    ).toMatch(/200 codes/)
    fail('23514')
    expect(
      (
        await addDiscountCode(
          {},
          form({ code: 'OLD5', percent: '5', expires: '2026-01-01' })
        )
      ).error
    ).toMatch(/has passed/)
  })
})

describe('retireDiscountCode', () => {
  it('retires by id, and refuses anything that is not one', async () => {
    expect(await retireDiscountCode({}, form({ id: codeId }))).toEqual({
      message: 'Removed. New emails will not use it.'
    })
    expect(rpc).toHaveBeenCalledWith('retire_discount_code', {
      code_id: codeId
    })
    rpc.mockClear()
    expect((await retireDiscountCode({}, form({ id: 'x' }))).error).toMatch(
      /Reload/
    )
    expect(rpc).not.toHaveBeenCalled()
    fail('42501')
    expect((await retireDiscountCode({}, form({ id: codeId }))).error).toMatch(
      /owner or an admin/
    )
  })
})
