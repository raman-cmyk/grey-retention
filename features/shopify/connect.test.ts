// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
import { ShopifyError } from '@/lib/providers/shopify/errors'
import {
  SampleShopifyStore,
  sampleShop
} from '@/lib/providers/shopify/sample-store'
import {
  checkClientId,
  checkClientSecret,
  connectStoreKey,
  missingReads,
  refusalWords
} from './connect'
import { shopifyMode, signInConfig } from './mode'

const key = {
  domain: 'cedar-lane.myshopify.com',
  clientId: 'b'.repeat(32),
  clientSecret: 'shpss_not_a_real_secret_0000'
}
type Answers = Record<string, { data?: unknown; error?: { code: string } }>
function database(
  answers: Answers = {},
  klaviyo: { mode: string; status: string } | null = {
    mode: 'live',
    status: 'connected'
  }
) {
  const rpc = vi.fn(async (name: string, args: unknown) => {
    void args
    return { data: null, error: null, ...answers[name] }
  })
  const chain = {
    select: () => chain,
    eq: () => chain,
    maybeSingle: async () => ({ data: klaviyo, error: null })
  }
  return { rpc, db: { rpc, from: () => chain } as never }
}
const input = {
  tenantId: 'tenant-1',
  userId: 'owner-1',
  key,
  mode: 'live' as const,
  website: 'www.cedar-lane.example'
}
const opened = (scopes: string[] | Error) => () => {
  const store = new SampleShopifyStore('www.cedar-lane.example')
  return {
    ask: (document: string, variables?: Record<string, unknown>) =>
      store.ask(document, variables),
    scopes: async () => {
      if (scopes instanceof Error) throw scopes
      return scopes
    }
  }
}
afterEach(() => vi.restoreAllMocks())

describe('the owner’s switches', () => {
  it('is off unless SHOPIFY_MODE is exactly live, and a sample only locally', () => {
    expect(shopifyMode({})).toBe('off')
    expect(shopifyMode({ SHOPIFY_MODE: 'LIVE' })).toBe('off')
    expect(shopifyMode({ SHOPIFY_MODE: 'sample' })).toBe('off')
    expect(shopifyMode({ SHOPIFY_MODE: 'sample', GREY_LOCAL_E2E: '1' })).toBe(
      'sample'
    )
    expect(shopifyMode({ SHOPIFY_MODE: 'live' })).toBe('live')
  })
  it('signs in only once Shopify’s access is switched on, at Shopify’s own address', () => {
    const on = { SHOPIFY_MODE: 'live', SHOPIFY_SIGN_IN: 'on' }
    expect(signInConfig({ SHOPIFY_MODE: 'live' })).toBeNull()
    expect(signInConfig({ SHOPIFY_SIGN_IN: 'on' })).toBeNull()
    expect(signInConfig(on)?.endpoint).toBe('https://mcp.shopify.com/mcp')
    for (const bad of [
      'https://mcp.shopify.com.evil.example/mcp',
      'http://mcp.shopify.com/mcp',
      'https://x@mcp.shopify.com/mcp',
      'nonsense'
    ])
      expect(signInConfig({ ...on, SHOPIFY_MCP_URL: bad })).toBeNull()
  })
})

describe('what the owner pastes', () => {
  it('names the mistake', () => {
    expect(checkClientId(key.clientId)).toEqual({})
    expect(checkClientId('').error).toContain('Paste')
    expect(checkClientId('123456789').error).toContain('app’s number')
    expect(checkClientId(key.clientSecret).error).toContain('is a secret')
    expect(checkClientId('hello').error).toContain('32 letters and numbers')
    expect(checkClientSecret(key.clientSecret)).toEqual({})
    expect(checkClientSecret('shpat_0000000000000000').error).toContain(
      'access token'
    )
    expect(checkClientSecret('two words here, long').error).toContain(
      'no spaces'
    )
  })
  it('counts a permission to change as one to read', () => {
    expect(missingReads(['read_products', 'write_discounts'])).toEqual([])
    expect(missingReads(['read_orders', 'read_products'])).toEqual([
      'read_discounts'
    ])
  })
})

describe('connecting with the store’s own key', () => {
  it('reads the store first, then saves it with only the key’s last letters', async () => {
    const { db, rpc } = database({ save_shopify_connection: { data: 1 } })
    const answer = await connectStoreKey(
      db,
      input,
      opened(['read_products', 'read_discounts'])
    )
    expect(answer.message).toContain('Shopify connected:')
    expect(rpc.mock.calls.map((c) => c[0])).toEqual([
      'begin_shopify_check',
      'save_shopify_connection'
    ])
    const saved = rpc.mock.calls[1]![1] as {
      connection: Record<string, unknown>
      payload: unknown
    }
    expect(saved.connection).toMatchObject({
      kind: 'key',
      live: true,
      keyHint: 'bbbb',
      canWrite: false,
      currency: 'USD'
    })
    expect(saved.payload).toEqual({
      clientId: key.clientId,
      clientSecret: key.clientSecret
    })
    // The secret is in the payload for the secret store, nowhere else.
    expect(JSON.stringify([saved.connection, answer])).not.toContain('shpss_')
  })

  it('notes a key that could also change the store', async () => {
    const { db, rpc } = database({ save_shopify_connection: { data: 1 } })
    await connectStoreKey(
      db,
      input,
      opened(['write_products', 'read_discounts'])
    )
    expect(rpc.mock.calls[1]![1]).toMatchObject({
      connection: { canWrite: true }
    })
  })

  it('saves nothing when the key may not read enough, or is refused', async () => {
    for (const [scopes, words] of [
      [['read_products'], 'read_products and read_discounts'],
      [new ShopifyError('rejected'), 'did not accept'],
      [new ShopifyError('not_installed'), 'not installed'],
      [new ShopifyError('other_organization'), 'different Shopify accounts'],
      [new ShopifyError('unknown_store'), 'no store at this address'],
      [new Error('odd'), 'could not reach Shopify']
    ] as const) {
      const { db, rpc } = database()
      const { error } = await connectStoreKey(
        db,
        input,
        opened(scopes as string[] | Error)
      )
      expect(error).toContain(words)
      expect(error).toContain('Nothing was saved.')
      expect(rpc).toHaveBeenCalledTimes(1)
    }
  })

  it('asks Shopify nothing after too many tries, or for someone else', async () => {
    const open = vi.fn(opened([]))
    for (const [code, words] of [
      ['PT409', 'Wait 15 minutes'],
      ['42501', 'Only the workspace owner'],
      ['XX000', 'could not check']
    ] as const) {
      const { db } = database({ begin_shopify_check: { error: { code } } })
      expect((await connectStoreKey(db, input, open)).error).toContain(words)
    }
    expect(open).not.toHaveBeenCalled()
  })

  it('says so when the store was not saved', async () => {
    const { db } = database({
      save_shopify_connection: { error: { code: '23514' } }
    })
    expect(
      (
        await connectStoreKey(
          db,
          input,
          opened(['read_products', 'read_discounts'])
        )
      ).error
    ).toContain('could not save')
  })

  it('connects the sample store only with the sample key', async () => {
    const sample = { ...input, mode: 'sample' as const }
    const { db } = database({ save_shopify_connection: { data: 1 } })
    expect((await connectStoreKey(db, sample)).error).toContain(
      'did not accept'
    )
    expect(
      (await connectStoreKey(db, { ...sample, key: sampleShop })).message
    ).toContain('connected')
  })

  it('warns when the store looks like another brand’s', async () => {
    const connect = (website: string) =>
      connectStoreKey(
        database({ save_shopify_connection: { data: 1 } }).db,
        { ...input, website },
        opened(['read_products', 'read_discounts'])
      )
    const other = await connect('www.other.example')
    expect(other.other).toBe(true)
    expect(other.message).toContain('disconnect it now')
    for (const own of ['cedar-lane.example', 'www.cedar-lane.example', '']) {
      const answer = await connect(own)
      expect(answer).not.toHaveProperty('other')
      expect(answer.message).not.toContain('wrong store')
    }
  })

  it('says when the products are read only if Klaviyo is there to start it', async () => {
    const connect = async (klaviyo: { mode: string; status: string } | null) =>
      (
        await connectStoreKey(
          database({ save_shopify_connection: { data: 1 } }, klaviyo).db,
          input,
          opened(['read_products', 'read_discounts'])
        )
      ).message
    expect(await connect({ mode: 'live', status: 'connected' })).toContain(
      'about 15 minutes'
    )
    for (const klaviyo of [
      null,
      { mode: 'live', status: 'expired' },
      { mode: 'fixture', status: 'connected' }
    ])
      expect(await connect(klaviyo)).toContain('Connect Klaviyo too')
  })

  it('has words for everything Shopify may answer', () => {
    for (const kind of [
      'rejected',
      'not_installed',
      'other_organization',
      'unknown_store',
      'missing_access',
      'rate_limited',
      'unavailable',
      'invalid_response'
    ] as const)
      expect(refusalWords(new ShopifyError(kind))).toMatch(
        /^[A-Z].{20,}Nothing was saved\.$/
      )
  })
})
