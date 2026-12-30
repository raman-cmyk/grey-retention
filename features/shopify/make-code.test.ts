// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
import { ShopifyError } from '@/lib/providers/shopify/errors'
import type { OpenStore } from './connection'
import { makeStoreCode, storeCodes } from './make-code'

const rpc = vi.fn()
const db = { rpc } as never
const wanted = { code: 'SPRING15', percent: 15, endsAt: null }
const change = vi.fn()
const ask = vi.fn()
const open = async () =>
  ({ store: { ask, change }, revision: 3 }) as unknown as OpenStore
const make = () => makeStoreCode(db, 't', wanted, open)
const kept = (percentage: number, status = 'ACTIVE') => ({
  c0: {
    codeDiscount: {
      __typename: 'DiscountCodeBasic',
      status,
      customerGets: { value: { percentage } }
    }
  }
})
const said = (userErrors: unknown[]) => ({
  discountCodeBasicCreate: {
    codeDiscountNode: userErrors.length ? null : { id: '1' },
    userErrors
  }
})
beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  rpc.mockReset().mockResolvedValue({ data: null, error: null })
  change.mockReset().mockResolvedValue(said([]))
  ask.mockReset().mockResolvedValue({ c0: null })
})
afterEach(() => vi.restoreAllMocks())

describe('a code in the brand’s own store (OFFER-CODES-001)', () => {
  it('is made', async () => {
    expect(await make()).toBeNull()
  })
  it('needs a connected store, with its own key', async () => {
    expect(await makeStoreCode(db, 't', wanted, async () => null)).toMatch(
      /not connected/
    )
    const signedIn = async () =>
      ({ store: { ask }, revision: 1 }) as unknown as OpenStore
    expect(await makeStoreCode(db, 't', wanted, signedIn)).toMatch(/only read/)
  })
  it('says which code has the name already', async () => {
    change.mockResolvedValue(said([{ code: 'TAKEN' }]))
    ask.mockResolvedValue(kept(0.1))
    expect(await make()).toBe(
      'Your store already has another code named SPRING15, for 10% off. Choose another name.'
    )
    ask.mockResolvedValue(kept(0.1, 'EXPIRED'))
    expect(await make()).toMatch(/which has ended/)
  })
  it('keeps the connection when only this permission is missing', async () => {
    change.mockRejectedValue(new ShopifyError('missing_access'))
    expect(await make()).toMatch(/write_discounts/)
    expect(rpc).not.toHaveBeenCalled()
  })
  it('marks a refused key, and is honest about an unclear answer', async () => {
    change.mockRejectedValue(new ShopifyError('rejected'))
    expect(await make()).toMatch(/connects it again/)
    expect(rpc).toHaveBeenCalledWith('expire_shopify_connection', {
      t: 't',
      expected: 3
    })
    change.mockRejectedValue(new ShopifyError('unavailable'))
    expect(await make()).toMatch(/never made twice/)
    change.mockRejectedValue(new ShopifyError('rate_limited'))
    expect(await make()).toMatch(/slow down/)
  })
  it('is offered only for a working store with its own key', async () => {
    const status = {
      connected: true,
      kind: 'key',
      live: true,
      status: 'connected',
      shopName: 'Cedar Lane',
      shopDomain: 'cedar-lane.myshopify.com',
      keyHint: 'bbbb',
      canWrite: false,
      connectedAt: '',
      checkedAt: null
    }
    const live = { SHOPIFY_MODE: 'live' } as unknown as NodeJS.ProcessEnv
    const with_ = (over: object, env = live) => {
      rpc.mockResolvedValue({ data: { ...status, ...over }, error: null })
      return storeCodes(db, 't', env)
    }
    expect(await with_({})).toBe('make')
    expect(await with_({ kind: 'sign_in' })).toBe('connect')
    expect(await with_({ status: 'expired' })).toBe('connect')
    expect(await with_({ live: false })).toBe('connect')
    expect(await with_({}, {} as NodeJS.ProcessEnv)).toBe('off')
  })
})
