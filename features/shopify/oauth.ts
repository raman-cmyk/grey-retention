import 'server-only'
import { z } from 'zod'
import { readBounded } from '@/lib/providers/bounded-read'
import { ShopifyError } from '@/lib/providers/shopify/errors'
import type { SignInConfig } from './mode'

/**
 * The standard MCP sign-in (OAuth 2.1 with PKCE), found from Shopify's MCP
 * address: its protected-resource document names the sign-in server, whose
 * own document names its pages. Only Shopify's addresses are ever called
 * or sent the owner to. Shopify has not published these details, so this
 * follows the MCP standard and is untried until Shopify gives access.
 */
export type Fetcher = typeof fetch

/** What is kept (in Vault) for a sign-in. */
export const signInTokens = z.object({
  accessToken: z.string().min(1).max(20_000),
  refreshToken: z.string().max(20_000).nullable(),
  clientId: z.string().max(2_000),
  clientSecret: z.string().max(2_000).nullable(),
  tokenEndpoint: z.string().max(2_000)
})
export type SignInTokens = z.infer<typeof signInTokens>

/** An HTTPS address of shopify.com or below it, nothing else. */
export function shopifyAddress(value: string): URL {
  const url = new URL(value)
  if (
    url.protocol !== 'https:' ||
    url.port ||
    url.username ||
    url.password ||
    !(url.hostname === 'shopify.com' || url.hostname.endsWith('.shopify.com'))
  )
    throw new ShopifyError('invalid_response')
  return url
}

async function call(
  fetcher: Fetcher,
  address: string,
  init: RequestInit = {}
): Promise<{ status: number; body: unknown }> {
  const url = shopifyAddress(address)
  try {
    const response = await fetcher(url, {
      ...init,
      headers: { accept: 'application/json', ...init.headers },
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(10_000)
    })
    const text = await readBounded(response, 200_000)
    let body: unknown = null
    try {
      body = JSON.parse(text)
    } catch {
      // Not JSON: the caller sees nothing it knows.
    }
    return { status: response.status, body }
  } catch {
    throw new ShopifyError('unavailable')
  }
}

/** The same address, whether or not it ends in a slash. */
const same = (a: string, b: string) =>
  a.replace(/\/$/, '') === b.replace(/\/$/, '')

const resourceDocument = z.object({
  resource: z.string(),
  authorization_servers: z.array(z.string()).min(1),
  scopes_supported: z.array(z.string()).nullish()
})
const serverDocument = z.object({
  issuer: z.string(),
  authorization_endpoint: z.string(),
  token_endpoint: z.string(),
  registration_endpoint: z.string().nullish(),
  code_challenge_methods_supported: z.array(z.string()),
  scopes_supported: z.array(z.string()).nullish()
})
export type SignInServer = {
  issuer: string
  authorize: string
  token: string
  register: string | null
  /** Only the reads GROS needs, when the server names its scopes. */
  scope: string | null
}

/** The well-known document of an address, with its path and without. */
async function wellKnown(fetcher: Fetcher, address: string, names: string[]) {
  const url = shopifyAddress(address)
  const path = url.pathname.replace(/\/$/, '')
  for (const name of names)
    for (const at of path ? [`/${name}${path}`, `/${name}`] : [`/${name}`]) {
      const { status, body } = await call(
        fetcher,
        `${url.origin}/.well-known${at}`
      )
      if (status === 200 && body) return body
    }
  throw new ShopifyError('invalid_response')
}

const wanted = ['read_products', 'read_discounts']

export async function findSignIn(
  config: SignInConfig,
  fetcher: Fetcher = fetch
): Promise<SignInServer> {
  const resource = resourceDocument.safeParse(
    await wellKnown(fetcher, config.endpoint, ['oauth-protected-resource'])
  )
  // Each document must be about the address it was found at (RFC 9728,
  // RFC 8414), so one server cannot answer for another.
  if (!resource.success || !same(resource.data.resource, config.endpoint))
    throw new ShopifyError('invalid_response')
  const authority = resource.data.authorization_servers[0]!
  const server = serverDocument.safeParse(
    await wellKnown(fetcher, authority, [
      'oauth-authorization-server',
      'openid-configuration'
    ])
  )
  if (!server.success) throw new ShopifyError('invalid_response')
  const s = server.data
  // MCP: no sign-in with a server that does not say it checks PKCE.
  if (
    !same(s.issuer, authority) ||
    !s.code_challenge_methods_supported.includes('S256')
  )
    throw new ShopifyError('invalid_response')
  const known = resource.data.scopes_supported ?? s.scopes_supported ?? []
  return {
    issuer: s.issuer,
    authorize: shopifyAddress(s.authorization_endpoint).href,
    token: shopifyAddress(s.token_endpoint).href,
    register: s.registration_endpoint
      ? shopifyAddress(s.registration_endpoint).href
      : null,
    scope: wanted.every((w) => known.includes(w)) ? wanted.join(' ') : null
  }
}

/** The app that signs in: the one Shopify gave, or one registered now. */
export async function signInClient(
  config: SignInConfig,
  server: SignInServer,
  redirectUri: string,
  fetcher: Fetcher = fetch
): Promise<{ clientId: string; clientSecret: string | null }> {
  if (config.clientId)
    return { clientId: config.clientId, clientSecret: config.clientSecret }
  if (!server.register) throw new ShopifyError('missing_access')
  const { status, body } = await call(fetcher, server.register, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      client_name: 'GROS',
      redirect_uris: [redirectUri],
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none'
    })
  })
  const made = z
    .object({
      client_id: z.string().min(1).max(2_000),
      client_secret: z.string().max(2_000).nullish()
    })
    .safeParse(body)
  if (status >= 400 || !made.success)
    throw new ShopifyError(status === 403 ? 'missing_access' : 'rejected', {
      status
    })
  return {
    clientId: made.data.client_id,
    clientSecret: made.data.client_secret ?? null
  }
}

const tokenAnswer = z.object({
  access_token: z.string().min(1).max(20_000),
  refresh_token: z.string().max(20_000).nullish(),
  expires_in: z.number().positive().max(31_536_000).nullish(),
  token_type: z.string().toLowerCase().pipe(z.literal('bearer')),
  scope: z.string().max(5_000).nullish()
})

async function trade(
  fetcher: Fetcher,
  from: Omit<SignInTokens, 'accessToken'>,
  grant: Record<string, string>
): Promise<{ tokens: SignInTokens; expiresAt: string; scopes: string[] }> {
  const { status, body } = await call(fetcher, from.tokenEndpoint, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      ...grant,
      client_id: from.clientId,
      ...(from.clientSecret ? { client_secret: from.clientSecret } : {})
    }).toString()
  })
  if (status === 429 || status >= 500)
    throw new ShopifyError('unavailable', { status })
  if (status >= 400) throw new ShopifyError('rejected', { status })
  const answer = tokenAnswer.safeParse(body)
  if (!answer.success) throw new ShopifyError('invalid_response', { status })
  const a = answer.data
  return {
    tokens: {
      accessToken: a.access_token,
      refreshToken: a.refresh_token ?? from.refreshToken,
      clientId: from.clientId,
      clientSecret: from.clientSecret,
      tokenEndpoint: from.tokenEndpoint
    },
    // No end given: treated as an hour, then renewed.
    expiresAt: new Date(
      Date.now() + (a.expires_in ?? 3600) * 1000
    ).toISOString(),
    scopes: (a.scope ?? '').split(/[\s,]+/).filter(Boolean)
  }
}

export const tradeCode = (
  config: SignInConfig,
  from: Omit<SignInTokens, 'accessToken' | 'refreshToken'>,
  input: { code: string; verifier: string; redirectUri: string },
  fetcher: Fetcher = fetch
) =>
  trade(
    fetcher,
    { ...from, refreshToken: null },
    {
      grant_type: 'authorization_code',
      code: input.code,
      code_verifier: input.verifier,
      redirect_uri: input.redirectUri,
      resource: config.endpoint
    }
  )

export function renewTokens(
  config: SignInConfig,
  tokens: SignInTokens,
  fetcher: Fetcher = fetch
) {
  if (!tokens.refreshToken) throw new ShopifyError('rejected')
  return trade(fetcher, tokens, {
    grant_type: 'refresh_token',
    refresh_token: tokens.refreshToken,
    resource: config.endpoint
  })
}
