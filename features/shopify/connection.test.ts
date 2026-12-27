// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const oauth = vi.hoisted(() => ({ renewTokens: vi.fn() }))
vi.mock('./oauth', async (actual) => ({
  ...(await actual<typeof import('./oauth')>()),
  renewTokens: oauth.renewTokens
}))
import { ShopifyError } from '@/lib/providers/shopify/errors'
import { ShopifyKeyStore } from '@/lib/providers/shopify/key-store'
import {
  SampleShopifyStore,
  sampleShop
} from '@/lib/providers/shopify/sample-store'
import { ShopifySignInStore } from '@/lib/providers/shopify/sign-in-store'
import {
  openStore,
  shopifySettings,
  storeConnected,
  storeFailed
} from './connection'

const secret = 'shpss_not_a_real_secret_0000'
const key = {
  kind: 'key',
  live: true,
  shopDomain: 'cedar-lane.myshopify.com',
  currency: 'USD',
  revision: 3,
  renew: false,
  payload: { clientId: 'b'.repeat(32), clientSecret: secret }
}
const tokens = {
  accessToken: 'access-0',
  refreshToken: 'refresh-0',
  clientId: 'gros',
  clientSecret: null,
  tokenEndpoint: 'https://accounts.shopify.com/token'
}
const signedIn = { ...key, kind: 'sign_in', payload: tokens }
const env = (values: Record<string, string>) =>
  values as unknown as NodeJS.ProcessEnv
const live = env({ SHOPIFY_MODE: 'live', SHOPIFY_SIGN_IN: 'on' })
const sample = env({ SHOPIFY_MODE: 'sample', GREY_LOCAL_E2E: '1' })

function database(answers: Record<string, unknown>) {
  const rpc = vi.fn(async (name: string, args: unknown) => {
    void args
    const answer = answers[name]
    return answer instanceof Error
      ? { data: null, error: { code: 'XX000' } }
      : { data: answer ?? null, error: null }
  })
  const chain = {
    select: () => chain,
    eq: () => chain,
    maybeSingle: async () => ({
      data: { domain: 'www.x.example' },
      error: null
    })
  }
  return { rpc, db: { rpc, from: () => chain } as never }
}
let warned: ReturnType<typeof vi.spyOn>
beforeEach(() => {
  warned = vi.spyOn(console, 'warn').mockImplementation(() => {})
  oauth.renewTokens.mockReset()
})
afterEach(() => vi.restoreAllMocks())

describe('opening the brand’s store', () => {
  it('reads nothing at all while the switch is off', async () => {
    const { db, rpc } = database({ read_shopify_connection: key })
    expect(await openStore(db, 't', { env: env({}) })).toBeNull()
    expect(rpc).not.toHaveBeenCalled()
  })
  it('opens a key, a sign-in and the sample store, each only in its own mode', async () => {
    const open = async (connection: unknown, how: NodeJS.ProcessEnv) =>
      openStore(database({ read_shopify_connection: connection }).db, 't', {
        env: how
      })
    expect((await open(key, live))?.store).toBeInstanceOf(ShopifyKeyStore)
    expect((await open(signedIn, live))?.store).toBeInstanceOf(
      ShopifySignInStore
    )
    const made = { ...key, live: false, shopDomain: sampleShop.domain }
    expect((await open(made, sample))?.store).toBeInstanceOf(SampleShopifyStore)
    // Never a real store in sample mode, nor sample products in a live one.
    expect(await open(key, sample)).toBeNull()
    expect(await open(made, live)).toBeNull()
    expect(
      await open({ ...made, shopDomain: key.shopDomain }, sample)
    ).toBeNull()
    expect(await open(signedIn, env({ SHOPIFY_MODE: 'live' }))).toBeNull()
    expect(await open(null, live)).toBeNull()
    expect(await open({ ...key, shopDomain: 'evil.example' }, live)).toBeNull()
  })
  it('waits for another run that renews the sign-in', async () => {
    const { db } = database({ read_shopify_connection: { busy: true } })
    await expect(openStore(db, 't', { env: live })).rejects.toMatchObject({
      kind: 'unavailable'
    })
  })
  it('throws, never "not connected", when the database cannot say', async () => {
    const { db } = database({ read_shopify_connection: new Error() })
    await expect(openStore(db, 't', { env: live })).rejects.toThrow()
  })
  it('renews a sign-in that ends soon and keeps the new one', async () => {
    const fresh = {
      tokens: { ...tokens, accessToken: 'access-1' },
      expiresAt: '2027-01-01T00:00:00Z',
      scopes: []
    }
    oauth.renewTokens.mockResolvedValue(fresh)
    const { db, rpc } = database({
      read_shopify_connection: { ...signedIn, renew: true },
      renew_shopify_sign_in: 4
    })
    // Its answers are saved under the connection as it is after renewing.
    expect(await openStore(db, 't', { env: live })).toMatchObject({
      domain: key.shopDomain,
      revision: 4
    })
    expect(rpc).toHaveBeenCalledWith('renew_shopify_sign_in', {
      t: 't',
      expected: 3,
      payload: fresh.tokens,
      expires: fresh.expiresAt
    })
    const lost = database({
      read_shopify_connection: { ...signedIn, renew: true },
      renew_shopify_sign_in: new Error()
    })
    await expect(openStore(lost.db, 't', { env: live })).rejects.toMatchObject({
      kind: 'unavailable'
    })
  })
  it('asks the owner to sign in again only when Shopify refuses the renewal', async () => {
    const renewing = { read_shopify_connection: { ...signedIn, renew: true } }
    oauth.renewTokens.mockRejectedValueOnce(new ShopifyError('rejected'))
    const refused = database(renewing)
    expect(await openStore(refused.db, 't', { env: live })).toBeNull()
    expect(refused.rpc).toHaveBeenCalledWith('expire_shopify_connection', {
      t: 't',
      expected: 3
    })
    oauth.renewTokens.mockRejectedValueOnce(new ShopifyError('unavailable'))
    const away = database(renewing)
    await expect(openStore(away.db, 't', { env: live })).rejects.toMatchObject({
      kind: 'unavailable'
    })
    expect(away.rpc).toHaveBeenCalledTimes(1)
  })
})

describe('a store that could not be read', () => {
  it.each([
    ['rejected', 'expired'],
    ['not_installed', 'expired'],
    ['other_organization', 'expired'],
    ['unknown_store', 'expired'],
    ['missing_access', 'expired'],
    ['rate_limited', 'failed'],
    ['unavailable', 'failed'],
    ['invalid_response', 'failed']
  ] as const)('%s leaves the connection %s', async (kind, expected) => {
    const { db, rpc } = database({})
    expect(await storeFailed(db, 't', 3, new ShopifyError(kind), 'X')).toBe(
      expected
    )
    expect(rpc).toHaveBeenCalledTimes(expected === 'expired' ? 1 : 0)
  })
  it('logs what kind of failure it was, never the words of an error', async () => {
    await storeFailed(database({}).db, 't', 3, new Error(secret), 'X')
    expect(warned).toHaveBeenCalled()
    expect(JSON.stringify(warned.mock.calls)).not.toContain(secret)
  })
})

describe('what Settings is told', () => {
  const status = {
    connected: true,
    kind: 'key',
    live: true,
    status: 'connected',
    shopName: 'Cedar Lane',
    shopDomain: 'cedar-lane.myshopify.com',
    keyHint: 'bbbb',
    canWrite: false,
    connectedAt: '2026-12-27T10:00:00Z',
    checkedAt: null
  }
  it('is never more than the safe status', async () => {
    const { db } = database({ shopify_status: { ...status, payload: secret } })
    const read = await shopifySettings(db, 't', live)
    expect(read).toEqual({ mode: 'live', signIn: true, status })
  })
  it('offers a store to the chat only when there is one it can ask', async () => {
    const asked = (answer: unknown, how = live) =>
      storeConnected(database({ shopify_status: answer }).db, 't', how)
    expect(await asked(status)).toBe(true)
    expect(await asked({ ...status, status: 'expired' })).toBe(false)
    expect(await asked({ connected: false })).toBe(false)
    expect(await asked(new Error())).toBe(false)
    // A real store is not read in sample mode, nor any when off.
    expect(await asked(status, sample)).toBe(false)
    expect(await asked(status, env({}))).toBe(false)
  })
  it('knows "not connected" from "could not be read", and asks nothing when off', async () => {
    expect(
      (
        await shopifySettings(
          database({ shopify_status: { connected: false } }).db,
          't',
          live
        )
      ).status
    ).toEqual({ connected: false })
    expect(
      (
        await shopifySettings(
          database({ shopify_status: new Error() }).db,
          't',
          live
        )
      ).status
    ).toBeNull()
    const off = database({ shopify_status: status })
    expect(await shopifySettings(off.db, 't', env({}))).toEqual({
      mode: 'off',
      signIn: false,
      status: null
    })
    expect(off.rpc).not.toHaveBeenCalled()
  })
})
