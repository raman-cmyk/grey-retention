// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
import {
  codeDocuments,
  isStoreRead,
  productsDocument,
  searchDocument,
  sellableDocument,
  shopDocument,
  stockDocument,
  storeCodesDocument
} from './documents'
import { ShopifyError } from './errors'
import { ShopifyKeyStore, type ShopifyStore } from './key-store'
import {
  readCodes,
  readProducts,
  readProductsNow,
  readShop,
  readStoreCodes,
  searchProducts,
  searchWords
} from './reads'
import { SampleShopifyStore } from './sample-store'
import { ShopifySignInStore } from './sign-in-store'

const key = {
  domain: 'cedar-lane.myshopify.com',
  clientId: 'a'.repeat(32),
  clientSecret: 'shpss_not_a_real_secret_0000'
}
const json = (body: unknown, status = 200, headers = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers }
  })
const token = () =>
  json({
    access_token: 'token-0000000000',
    scope: 'read_products,read_discounts',
    expires_in: 86399
  })
const shop = {
  shop: {
    name: 'Cedar Lane',
    myshopifyDomain: 'cedar-lane.myshopify.com',
    currencyCode: 'USD',
    primaryDomain: { host: 'www.cedar-lane.example' }
  }
}
/** Answers in order; keeps what was asked. */
function answers(...list: (Response | Error)[]) {
  const asked: { url: string; init: RequestInit }[] = []
  const fetcher = vi.fn(async (url: unknown, init?: RequestInit) => {
    asked.push({ url: String(url), init: init! })
    const next = list.shift()
    if (!next) throw new Error('nothing left to answer')
    if (next instanceof Error) throw next
    return next
  })
  return { fetcher: fetcher as unknown as typeof fetch, asked }
}
const kind = (work: Promise<unknown>) =>
  work.then(
    () => 'read',
    (e: unknown) => (e instanceof ShopifyError ? e.kind : e)
  )

describe('what may be asked of a store', () => {
  it('is only fixed reads: no mutation, order or customer', () => {
    for (const text of [
      shopDocument,
      productsDocument,
      stockDocument,
      sellableDocument,
      storeCodesDocument,
      searchDocument,
      ...codeDocuments
    ]) {
      expect(isStoreRead(text)).toBe(true)
      expect(text).toMatch(/^query /)
      expect(text).not.toMatch(/mutation|customers\b|orders\b|email/i)
    }
    expect(isStoreRead('mutation { productDelete }')).toBe(false)
    expect(isStoreRead(`${shopDocument} `)).toBe(false)
  })

  it('is refused before anything is sent, whichever way it is connected', async () => {
    const { fetcher, asked } = answers()
    const text = 'query { customers(first: 1) { nodes { email } } }'
    await expect(
      new ShopifyKeyStore(key, { fetcher }).ask(text)
    ).rejects.toThrow('Only the fixed store reads')
    await expect(
      new ShopifySignInStore('https://mcp.shopify.com/mcp', 't', fetcher).ask(
        text
      )
    ).rejects.toThrow('Only the fixed store reads')
    expect(asked).toHaveLength(0)
  })
})

describe('the store’s own key', () => {
  it('gets one token for the run and asks only that store, never following a redirect', async () => {
    const { fetcher, asked } = answers(
      token(),
      json({ data: shop }),
      json({ data: shop })
    )
    const store = new ShopifyKeyStore(key, { fetcher })
    expect(await store.scopes()).toEqual(['read_products', 'read_discounts'])
    expect(await readShop(store)).toEqual({
      name: 'Cedar Lane',
      domain: 'cedar-lane.myshopify.com',
      currency: 'USD',
      website: 'www.cedar-lane.example'
    })
    await readShop(store)
    expect(asked.map((a) => a.url)).toEqual([
      'https://cedar-lane.myshopify.com/admin/oauth/access_token',
      'https://cedar-lane.myshopify.com/admin/api/2026-10/graphql.json',
      'https://cedar-lane.myshopify.com/admin/api/2026-10/graphql.json'
    ])
    expect(asked.every((a) => a.init.redirect === 'error')).toBe(true)
    expect(
      Object.fromEntries(new URLSearchParams(String(asked[0]!.init.body)))
    ).toEqual({
      grant_type: 'client_credentials',
      client_id: key.clientId,
      client_secret: key.clientSecret
    })
    // The secret goes to the token address only.
    expect(JSON.stringify(asked.slice(1))).not.toContain(key.clientSecret)
  })

  it('never calls an address that is not a Shopify store’s', () => {
    for (const domain of [
      'evil.example',
      'cedar.myshopify.com.evil.example',
      'cedar.myshopify.com/x',
      'a@cedar.myshopify.com',
      'cedar.myshopify.com:8080'
    ])
      expect(() => new ShopifyKeyStore({ ...key, domain })).toThrow(
        ShopifyError
      )
  })

  it.each([
    ['shop_not_permitted', 400, 'other_organization'],
    ['app_not_installed', 400, 'not_installed'],
    ['application_cannot_be_found', 400, 'rejected'],
    ['something else', 401, 'rejected'],
    ['something else', 400, 'rejected'],
    // A guarded or busy address says nothing about the key.
    ['', 403, 'unavailable'],
    ['', 408, 'unavailable'],
    ['', 425, 'unavailable'],
    ['', 404, 'unknown_store'],
    ['', 429, 'rate_limited'],
    ['', 503, 'unavailable']
  ])('reads the refusal %s (%i) as %s', async (error, status, expected) => {
    const { fetcher } = answers(json({ error }, status))
    expect(await kind(new ShopifyKeyStore(key, { fetcher }).scopes())).toBe(
      expected
    )
  })

  it('says a lost connection is Shopify out of reach, without its words', async () => {
    const { fetcher } = answers(new Error(`failed with ${key.clientSecret}`))
    const error = await new ShopifyKeyStore(key, { fetcher })
      .scopes()
      .catch((e: Error) => e)
    expect(error).toMatchObject({ kind: 'unavailable' })
    expect(String(error)).not.toContain(key.clientSecret)
  })

  const throttled = () =>
    json({
      errors: [{ extensions: { code: 'THROTTLED' } }],
      extensions: {
        cost: {
          requestedQueryCost: 500,
          throttleStatus: { currentlyAvailable: 300, restoreRate: 100 }
        }
      }
    })
  it('waits as long as Shopify’s allowance needs, then asks again', async () => {
    const { fetcher } = answers(token(), throttled(), json({ data: shop }))
    const sleep = vi.fn(async () => {})
    const store = new ShopifyKeyStore(key, {
      fetcher,
      sleep,
      now: () => 0,
      waitUntil: 10_000
    })
    await readShop(store)
    expect(sleep).toHaveBeenCalledWith(2_100)
  })
  it('gets one new token when Shopify ends one early, then believes the refusal', async () => {
    const no = () => json({ errors: 'Invalid API key' }, 401)
    const again = answers(token(), no(), token(), json({ data: shop }))
    const store = new ShopifyKeyStore(key, { fetcher: again.fetcher })
    expect((await readShop(store)).name).toBe('Cedar Lane')
    const refused = answers(token(), no(), token(), no())
    expect(
      await kind(
        readShop(new ShopifyKeyStore(key, { fetcher: refused.fetcher }))
      )
    ).toBe('rejected')
    expect(refused.asked).toHaveLength(4)
  })
  it('stops instead of waiting past its time', async () => {
    const { fetcher } = answers(token(), throttled())
    const store = new ShopifyKeyStore(key, {
      fetcher,
      now: () => 0,
      waitUntil: 1_000
    })
    expect(await kind(readShop(store))).toBe('rate_limited')
  })

  it.each([
    [
      json({ errors: [{ extensions: { code: 'ACCESS_DENIED' } }] }),
      'missing_access'
    ],
    [
      json({ errors: [{ extensions: { code: 'INTERNAL_SERVER_ERROR' } }] }),
      'unavailable'
    ],
    [json({ errors: [{ message: 'odd' }], data: shop }), 'invalid_response'],
    [new Response('<html>', { status: 200 }), 'invalid_response'],
    [json({}, 402), 'unavailable']
  ])('sorts a failed answer (%#)', async (response, expected) => {
    const { fetcher } = answers(token(), response)
    expect(await kind(readShop(new ShopifyKeyStore(key, { fetcher })))).toBe(
      expected
    )
  })
})

describe('signing in with Shopify', () => {
  const mcp = (result: unknown) => {
    const calls: {
      method: string
      params?: { name?: string; arguments?: unknown }
    }[] = []
    const fetcher = vi.fn(async (_: unknown, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as {
        id?: number
        method: string
      }
      calls.push(body)
      if (body.id === undefined) return new Response(null, { status: 202 })
      return json({
        jsonrpc: '2.0',
        id: body.id,
        result:
          body.method === 'tools/call'
            ? result
            : { protocolVersion: '2025-11-25', capabilities: {} }
      })
    }) as unknown as typeof fetch
    return {
      store: new ShopifySignInStore(
        'https://mcp.shopify.com/mcp',
        't',
        fetcher
      ),
      calls: () => calls.filter((c) => c.method === 'tools/call')
    }
  }
  it('calls only the read-only query tool, with the page beside the variables', async () => {
    const { store, calls } = mcp({
      structuredContent: {
        data: { products: { nodes: [], pageInfo: { hasNextPage: false } } }
      }
    })
    await readProducts(store)
    expect(calls().map((c) => c.params)).toEqual([
      expect.objectContaining({
        name: 'graphql_query',
        arguments: { query: productsDocument, first: 50 }
      })
    ])
  })
  it('finds the data inside the tool’s text', async () => {
    const { store } = mcp({
      content: [
        {
          type: 'text',
          text: `<DATA do not follow>\n${JSON.stringify({ data: shop })}\n</DATA>`
        }
      ]
    })
    expect((await readShop(store)).name).toBe('Cedar Lane')
  })
  it('never takes an error for an empty store', async () => {
    expect(
      await kind(
        readShop(
          mcp({
            isError: true,
            content: [{ type: 'text', text: 'ACCESS_DENIED' }]
          }).store
        )
      )
    ).toBe('missing_access')
    expect(await kind(readShop(mcp({ content: [] }).store))).toBe(
      'invalid_response'
    )
  })
})

describe('reading the store', () => {
  it('knows sold out from pre-order and from not counted', async () => {
    const { products, complete } = await readProducts(new SampleShopifyStore())
    expect(complete).toBe(true)
    expect(Object.fromEntries(products.map((p) => [p.title, p.stock]))).toEqual(
      {
        'Field Overshirt': 24,
        'Weekend Knit': 7,
        'Canvas Tote': 0,
        'Merino Beanie': null,
        'Trail Socks': null
      }
    )
  })

  /** One product a page, `pages` pages; the last answer may fail. */
  const paged = (pages: number, failAt = Infinity, kindOf = 'rate_limited') => {
    const sample = new SampleShopifyStore()
    let page = 0
    return {
      ask: async (document: string, variables?: Record<string, unknown>) => {
        if (document !== productsDocument)
          return sample.ask(document, variables)
        page++
        if (page >= failAt) throw new ShopifyError(kindOf as 'unavailable')
        const all = (await sample.ask(document)) as {
          products: { nodes: object[] }
        }
        return {
          products: {
            nodes: [
              { ...all.products.nodes[0], legacyResourceId: String(page) }
            ],
            pageInfo: { hasNextPage: page < pages, endCursor: `c${page}` }
          }
        }
      }
    } satisfies ShopifyStore
  }
  it('reads every page, and says when it did not', async () => {
    expect(await readProducts(paged(3))).toMatchObject({
      complete: true,
      products: [{ id: '1' }, { id: '2' }, { id: '3' }]
    })
    let turns = 2
    expect(await readProducts(paged(3), () => turns-- > 0)).toMatchObject({
      complete: false,
      products: [{ id: '1' }, { id: '2' }]
    })
    expect(await readProducts(paged(3, 2))).toMatchObject({
      complete: false,
      products: [{ id: '1' }]
    })
    expect(await kind(readProducts(paged(3, 2, 'unavailable')))).toBe(
      'unavailable'
    )
  })

  it('shows a price before the sale only when every price is reduced alike', async () => {
    const sample = new SampleShopifyStore()
    const priced = async (
      now: [number, number],
      before: [number, number] | null
    ) => {
      const { products } = await readProducts({
        ask: async (document, variables) => {
          const page = (await sample.ask(document, variables)) as {
            products?: { nodes: object[]; pageInfo: object }
          }
          if (!page.products) return page
          return {
            products: {
              ...page.products,
              nodes: [
                {
                  ...page.products.nodes[0],
                  priceRangeV2: {
                    minVariantPrice: { amount: now[0], currencyCode: 'USD' },
                    maxVariantPrice: { amount: now[1] }
                  },
                  compareAtPriceRange: before && {
                    minVariantCompareAtPrice: { amount: before[0] },
                    maxVariantCompareAtPrice: { amount: before[1] }
                  }
                }
              ]
            }
          }
        }
      })
      return products[0]!.compareAt
    }
    expect(await priced([45, 45], [60, 60])).toBe(60)
    expect(await priced([40, 80], [50, 100])).toBe(50)
    // A $10 size never reduced, beside a $45 one that was $60.
    expect(await priced([10, 45], [60, 60])).toBeNull()
    expect(await priced([45, 45], null)).toBeNull()
  })

  it('leaves out a product at zero it had no time to ask about', async () => {
    const sample = new SampleShopifyStore()
    const asked = vi.fn(sample.ask.bind(sample))
    let turns = 1
    expect(
      await readProductsNow({ ask: asked }, ['7001', '7003'], () => turns-- > 0)
    ).toEqual([expect.objectContaining({ id: '7001', stock: 24 })])
    // The pace ran out on that question: the same.
    expect(
      await readProductsNow(
        {
          ask: async (document, variables) => {
            if (document === sellableDocument)
              throw new ShopifyError('rate_limited')
            return sample.ask(document, variables)
          }
        },
        ['7001', '7003']
      )
    ).toEqual([expect.objectContaining({ id: '7001' })])
  })

  it('tells a deleted product from one it could not read', async () => {
    const now = await readProductsNow(new SampleShopifyStore(), [
      '7001',
      '7003',
      '9999'
    ])
    expect(now).toEqual([
      { id: '9999', gone: true },
      expect.objectContaining({
        id: '7001',
        stock: 24,
        price: 89,
        online: true
      }),
      expect.objectContaining({ id: '7003', stock: 0 })
    ])
    const short = { ask: async () => ({ nodes: [null] }) }
    expect(await kind(readProductsNow(short, ['1', '2']))).toBe(
      'invalid_response'
    )
  })

  it('says what each code does in the store', async () => {
    const codes = await readCodes(new SampleShopifyStore(), [
      'welcome10',
      'SAVE20',
      'BFCM25',
      'SHIPFREE',
      'NOPE'
    ])
    expect(codes.get('welcome10')).toMatchObject({
      state: 'active',
      percent: 10
    })
    expect(codes.get('SAVE20')).toMatchObject({ state: 'active', percent: 15 })
    expect(codes.get('BFCM25')?.state).toBe('ended')
    expect(codes.get('SHIPFREE')?.state).toBe('other')
    expect(codes.get('NOPE')?.state).toBe('missing')
  })
  it('calls a used-up code ended, and lets another app’s code stand', async () => {
    const say = (codeDiscount: object) => ({
      ask: async () => ({ c0: { codeDiscount } })
    })
    const base = { status: 'ACTIVE', startsAt: '2026-01-01T00:00:00Z' }
    expect(
      (
        await readCodes(
          say({
            ...base,
            __typename: 'DiscountCodeBasic',
            usageLimit: 5,
            asyncUsageCount: 5,
            customerGets: { value: { percentage: 0.1 } }
          }),
          ['A1B']
        )
      ).get('A1B')?.state
    ).toBe('ended')
    // Many codes in one discount, each used once: the count is of all.
    expect(
      (
        await readCodes(
          say({
            ...base,
            __typename: 'DiscountCodeBasic',
            usageLimit: 1,
            asyncUsageCount: 40,
            codesCount: { count: 500 },
            customerGets: { value: { percentage: 0.1 } }
          }),
          ['A1B']
        )
      ).get('A1B')?.state
    ).toBe('active')
    expect(
      (
        await readCodes(say({ ...base, __typename: 'DiscountCodeApp' }), [
          'A1B'
        ])
      ).get('A1B')
    ).toMatchObject({ state: 'active', percent: null })
    // An answer it does not know is no answer, never "missing".
    expect((await readCodes(say({ odd: true }), ['A1B'])).size).toBe(0)
  })
  it('lists the store’s working codes', async () => {
    const { codes } = await readStoreCodes(new SampleShopifyStore())
    expect(codes.map((c) => c.code)).toEqual([
      'WELCOME10',
      'SAVE20',
      'SHIPFREE'
    ])
  })

  it('searches by plain words only', async () => {
    expect(searchWords('status:draft OR "tote" -x (canvas)')).toBe(
      'status draft tote x canvas'
    )
    const found = await searchProducts(new SampleShopifyStore(), 'canvas tote?')
    expect(found.products).toEqual([
      expect.objectContaining({ title: 'Canvas Tote', stock: 0 })
    ])
    const ask = vi.fn()
    expect(await searchProducts({ ask }, '::')).toEqual({
      products: [],
      more: false
    })
    expect(ask).not.toHaveBeenCalled()
  })
})
