// @vitest-environment node
import { createHash } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
import { sampleShop } from '@/lib/providers/shopify/sample-store'
import { shopifyNotices } from './notices'
import { renewTokens, shopifyAddress } from './oauth'
import { finishSignIn, startSignIn } from './sign-in'

const config = {
  endpoint: 'https://mcp.shopify.com/mcp',
  clientId: null,
  clientSecret: null
}
const redirectUri = 'https://gros.example/api/v1/shopify/callback'
const documents: Record<string, unknown> = {
  'https://mcp.shopify.com/.well-known/oauth-protected-resource/mcp': {
    resource: 'https://mcp.shopify.com/mcp',
    authorization_servers: ['https://accounts.shopify.com'],
    scopes_supported: ['read_products', 'read_discounts', 'write_products']
  },
  'https://accounts.shopify.com/.well-known/oauth-authorization-server': {
    issuer: 'https://accounts.shopify.com',
    authorization_endpoint: 'https://accounts.shopify.com/authorize',
    token_endpoint: 'https://accounts.shopify.com/token',
    registration_endpoint: 'https://accounts.shopify.com/register',
    code_challenge_methods_supported: ['S256']
  },
  'https://accounts.shopify.com/register': { client_id: 'gros-1' },
  'https://accounts.shopify.com/token': {
    access_token: 'access-secret',
    refresh_token: 'refresh-secret',
    expires_in: 3600,
    token_type: 'Bearer',
    scope: 'read_products read_discounts'
  }
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' }
  })
/** Shopify as the MCP standard says it answers, with some answers changed. */
function shopify(over: Record<string, unknown> = {}) {
  const asked: { url: string; body: string }[] = []
  const fetcher = vi.fn(async (input: unknown, init?: RequestInit) => {
    const url = String(input)
    asked.push({ url, body: String(init?.body ?? '') })
    if (url === config.endpoint) {
      const call = JSON.parse(String(init?.body)) as {
        id?: number
        method: string
      }
      if (call.id === undefined) return new Response(null, { status: 202 })
      return json({
        jsonrpc: '2.0',
        id: call.id,
        result:
          call.method === 'tools/call'
            ? {
                structuredContent: {
                  data: {
                    shop: {
                      name: 'Cedar Lane',
                      myshopifyDomain: sampleShop.domain,
                      currencyCode: 'USD',
                      primaryDomain: { host: 'www.cedar-lane.example' }
                    }
                  }
                }
              }
            : { protocolVersion: '2025-11-25', capabilities: {} }
      })
    }
    const answer = url in over ? over[url] : documents[url]
    return answer instanceof Response
      ? answer
      : answer
        ? json(answer)
        : json({}, 404)
  })
  return { fetcher: fetcher as unknown as typeof fetch, asked }
}
function database(
  answers: Record<string, unknown> = {},
  website = 'www.cedar-lane.example'
) {
  const rpc = vi.fn(async (name: string, args: unknown) => {
    void args
    const answer = answers[name]
    return answer && typeof answer === 'object' && 'code' in answer
      ? { data: null, error: answer }
      : { data: answer ?? null, error: null }
  })
  const chain = {
    select: () => chain,
    eq: () => chain,
    maybeSingle: async () => ({ data: { domain: website }, error: null })
  }
  return { rpc, db: { rpc, from: () => chain } as never }
}
const who = { tenantId: 't', userId: 'u', config }
let logged: ReturnType<typeof vi.spyOn>
beforeEach(() => {
  logged = vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => vi.restoreAllMocks())

describe('starting to sign in with Shopify', () => {
  it('sends the owner to Shopify’s own page, asking only to read', async () => {
    const { db, rpc } = database()
    const { fetcher, asked } = shopify()
    const start = await startSignIn({ ...who, db, redirectUri, fetcher })
    if (!('url' in start)) throw new Error(start.notice)
    const url = new URL(start.url)
    expect(url.origin + url.pathname).toBe(
      'https://accounts.shopify.com/authorize'
    )
    expect(rpc.mock.calls.map((c) => c[0])).toEqual([
      'begin_shopify_check',
      'begin_shopify_sign_in'
    ])
    const begun = rpc.mock.calls[1]![1] as {
      state_hash: string
      payload: { verifier: string }
    }
    expect(Object.fromEntries(url.searchParams)).toEqual({
      response_type: 'code',
      client_id: 'gros-1',
      redirect_uri: redirectUri,
      state: start.state,
      code_challenge: createHash('sha256')
        .update(begun.payload.verifier)
        .digest('base64url'),
      code_challenge_method: 'S256',
      resource: config.endpoint,
      scope: 'read_products read_discounts'
    })
    // Only the state's hash is kept beside the workspace.
    expect(begun.state_hash).toBe(
      createHash('sha256').update(start.state).digest('hex')
    )
    expect(
      asked.every((a) => new URL(a.url).hostname.endsWith('.shopify.com'))
    ).toBe(true)
  })
  it('uses the app Shopify gave GROS when there is one', async () => {
    const { db } = database()
    const { fetcher, asked } = shopify()
    const start = await startSignIn({
      ...who,
      config: { ...config, clientId: 'given', clientSecret: 's' },
      db,
      redirectUri,
      fetcher
    })
    expect('url' in start && start.url).toContain('client_id=given')
    expect(asked.some((a) => a.url.endsWith('/register'))).toBe(false)
  })
  it('goes nowhere else, whatever a document says', async () => {
    const server =
      'https://accounts.shopify.com/.well-known/oauth-authorization-server'
    const resource =
      'https://mcp.shopify.com/.well-known/oauth-protected-resource/mcp'
    const { code_challenge_methods_supported: pkce, ...silent } = documents[
      server
    ] as Record<string, unknown>
    expect(pkce).toEqual(['S256'])
    for (const over of [
      {
        [resource]: {
          ...(documents[resource] as object),
          authorization_servers: ['https://evil.example']
        }
      },
      // Each document must be about the address it was found at.
      {
        [resource]: {
          ...(documents[resource] as object),
          resource: 'https://other.shopify.com/mcp'
        }
      },
      {
        [server]: {
          ...(documents[server] as object),
          issuer: 'https://other.shopify.com'
        }
      },
      // A server that does not say it checks PKCE.
      { [server]: silent },
      {
        [server]: {
          ...(documents[server] as object),
          authorization_endpoint: 'https://evil.example/authorize'
        }
      },
      {
        [server]: {
          ...(documents[server] as object),
          code_challenge_methods_supported: ['plain']
        }
      },
      { 'https://accounts.shopify.com/register': json({}, 403) }
    ]) {
      const { db, rpc } = database()
      const { fetcher, asked } = shopify(over)
      expect(await startSignIn({ ...who, db, redirectUri, fetcher })).toEqual({
        notice: 'shopify-failed'
      })
      expect(rpc.mock.calls.map((c) => c[0])).toEqual(['begin_shopify_check'])
      expect(asked.some((a) => a.url.includes('evil'))).toBe(false)
    }
    for (const bad of [
      'https://shopify.com.evil.example/x',
      'https://evilshopify.com/',
      'http://accounts.shopify.com/',
      'https://a:b@accounts.shopify.com/'
    ])
      expect(() => shopifyAddress(bad)).toThrow()
  })
  it('says to wait after too many tries', async () => {
    const { db } = database({ begin_shopify_sign_in: { code: 'PT409' } })
    expect(
      await startSignIn({ ...who, db, redirectUri, fetcher: shopify().fetcher })
    ).toEqual({ notice: 'shopify-wait' })
    // Counted before Shopify is asked anything.
    for (const [code, notice] of [
      ['PT409', 'shopify-wait'],
      ['42501', 'shopify-failed']
    ] as const) {
      const { fetcher, asked } = shopify()
      expect(
        await startSignIn({
          ...who,
          db: database({ begin_shopify_check: { code } }).db,
          redirectUri,
          fetcher
        })
      ).toEqual({ notice })
      expect(asked).toHaveLength(0)
    }
  })
})

describe('coming back from Shopify', () => {
  const state = 's'.repeat(43)
  const pending = {
    verifier: 'verifier-secret',
    clientId: 'gros-1',
    clientSecret: null,
    tokenEndpoint: 'https://accounts.shopify.com/token',
    issuer: 'https://accounts.shopify.com',
    redirectUri
  }
  const back = {
    ...who,
    state,
    cookie: state,
    code: 'code-secret',
    issuer: null as string | null,
    cancelled: false
  }
  it('trades the code once and saves the store it belongs to', async () => {
    const { db, rpc } = database({
      consume_shopify_sign_in: pending,
      save_shopify_connection: 1
    })
    const { fetcher, asked } = shopify()
    expect(await finishSignIn({ ...back, db, fetcher })).toBe(
      'shopify-connected'
    )
    expect(
      Object.fromEntries(
        new URLSearchParams(asked.find((a) => a.url.endsWith('/token'))!.body)
      )
    ).toMatchObject({
      grant_type: 'authorization_code',
      code: 'code-secret',
      code_verifier: 'verifier-secret',
      resource: config.endpoint
    })
    expect(rpc.mock.calls[1]).toEqual([
      'save_shopify_connection',
      expect.objectContaining({
        connection: expect.objectContaining({
          kind: 'sign_in',
          live: true,
          shopDomain: sampleShop.domain,
          canWrite: false
        }),
        payload: expect.objectContaining({ accessToken: 'access-secret' })
      })
    ])
  })
  it('says so when the store’s website is another brand’s', async () => {
    const { db } = database(
      { consume_shopify_sign_in: pending, save_shopify_connection: 1 },
      'www.other.example'
    )
    expect(
      await finishSignIn({ ...back, db, fetcher: shopify().fetcher })
    ).toBe('shopify-other-store')
    expect(shopifyNotices['shopify-other-store']).toContain('disconnect it now')
  })
  it('asks Shopify nothing for a state that is not this owner’s own', async () => {
    const { db, rpc } = database({ consume_shopify_sign_in: null })
    const { fetcher, asked } = shopify()
    for (const over of [
      { cookie: null },
      { state: null },
      { cookie: 'x'.repeat(43) },
      { state: 'short', cookie: 'short' }
    ])
      expect(await finishSignIn({ ...back, ...over, db, fetcher })).toBe(
        'shopify-failed'
      )
    expect(rpc).not.toHaveBeenCalled()
    // Used before, or another person's.
    expect(await finishSignIn({ ...back, db, fetcher })).toBe('shopify-failed')
    expect(asked).toHaveLength(0)
  })
  it('never trades an answer from another sign-in server', async () => {
    const { db } = database({ consume_shopify_sign_in: pending })
    const { fetcher, asked } = shopify()
    expect(
      await finishSignIn({
        ...back,
        issuer: 'https://evil.example',
        db,
        fetcher
      })
    ).toBe('shopify-failed')
    expect(asked).toHaveLength(0)
  })
  it('knows a cancelled sign-in from a failed one, and logs no secret', async () => {
    const { db } = database({ consume_shopify_sign_in: pending })
    expect(
      await finishSignIn({
        ...back,
        cancelled: true,
        db,
        fetcher: shopify().fetcher
      })
    ).toBe('shopify-cancelled')
    const { fetcher } = shopify({
      'https://accounts.shopify.com/token': json(
        { error: 'invalid_grant', hint: 'code-secret' },
        400
      )
    })
    expect(await finishSignIn({ ...back, db, fetcher })).toBe('shopify-failed')
    expect(JSON.stringify(logged.mock.calls)).not.toMatch(/-secret/)
  })
})

describe('renewing a sign-in', () => {
  const tokens = {
    accessToken: 'old',
    refreshToken: 'refresh-0',
    clientId: 'gros-1',
    clientSecret: null,
    tokenEndpoint: 'https://accounts.shopify.com/token'
  }
  it('keeps the refresh token when Shopify gives no new one', async () => {
    const { fetcher } = shopify({
      'https://accounts.shopify.com/token': {
        access_token: 'new',
        token_type: 'bearer'
      }
    })
    const fresh = await renewTokens(config, tokens, fetcher)
    expect(fresh.tokens).toMatchObject({
      accessToken: 'new',
      refreshToken: 'refresh-0'
    })
  })
  it('knows a refusal from an outage', async () => {
    const answering = (status: number) =>
      renewTokens(
        config,
        tokens,
        shopify({ 'https://accounts.shopify.com/token': json({}, status) })
          .fetcher
      )
    await expect(answering(400)).rejects.toMatchObject({ kind: 'rejected' })
    await expect(answering(503)).rejects.toMatchObject({ kind: 'unavailable' })
    await expect(answering(429)).rejects.toMatchObject({ kind: 'unavailable' })
  })
})
