import 'server-only'
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { z } from 'zod'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import { logger } from '@/lib/logger'
import { ShopifyError } from '@/lib/providers/shopify/errors'
import { readShop } from '@/lib/providers/shopify/reads'
import { ShopifySignInStore } from '@/lib/providers/shopify/sign-in-store'
import { otherBrand, saveStore } from './connect'
import type { SignInConfig } from './mode'
import { findSignIn, signInClient, tradeCode, type Fetcher } from './oauth'
import { shopifyRpc } from './rpc'

type Db = SupabaseClient<Database>
type Who = { db: Db; tenantId: string; userId: string; config: SignInConfig }

const hash = (value: string) => createHash('sha256').update(value).digest('hex')
const stateShape = /^[A-Za-z0-9_-]{43}$/

/** What finishing needs, kept (in Vault) for ten minutes. */
const pending = z.object({
  verifier: z.string(),
  clientId: z.string(),
  clientSecret: z.string().nullable(),
  tokenEndpoint: z.string(),
  issuer: z.string(),
  redirectUri: z.string()
})

/**
 * Starts signing in with Shopify: finds its sign-in page, and answers
 * where to send the owner and the state for their cookie, or a notice.
 */
export async function startSignIn(
  input: Who & { redirectUri: string; fetcher?: Fetcher }
): Promise<{ url: string; state: string } | { notice: string }> {
  const { db, config, redirectUri, fetcher = fetch } = input
  // The tries are counted before Shopify is asked anything.
  const tried = await shopifyRpc(db)('begin_shopify_check', {
    t: input.tenantId,
    actor: input.userId
  })
  if (tried.error)
    return {
      notice: tried.error.code === 'PT409' ? 'shopify-wait' : 'shopify-failed'
    }
  try {
    const server = await findSignIn(config, fetcher)
    const client = await signInClient(config, server, redirectUri, fetcher)
    const state = randomBytes(32).toString('base64url')
    const verifier = randomBytes(48).toString('base64url')
    const begun = await shopifyRpc(db)('begin_shopify_sign_in', {
      t: input.tenantId,
      actor: input.userId,
      state_hash: hash(state),
      payload: {
        verifier,
        ...client,
        tokenEndpoint: server.token,
        issuer: server.issuer,
        redirectUri
      } satisfies z.infer<typeof pending>
    })
    if (begun.error)
      return {
        notice: begun.error.code === 'PT409' ? 'shopify-wait' : 'shopify-failed'
      }
    const url = new URL(server.authorize)
    for (const [name, value] of Object.entries({
      response_type: 'code',
      client_id: client.clientId,
      redirect_uri: redirectUri,
      state,
      code_challenge: createHash('sha256').update(verifier).digest('base64url'),
      code_challenge_method: 'S256',
      resource: config.endpoint,
      ...(server.scope ? { scope: server.scope } : {})
    }))
      url.searchParams.set(name, value)
    return { url: url.href, state }
  } catch (error) {
    logger.warn('Shopify sign-in could not start', {
      code: error instanceof ShopifyError ? error.kind : 'unknown'
    })
    return { notice: 'shopify-failed' }
  }
}

/**
 * Finishes the owner's sign-in: checks the state against the cookie and
 * the database (once, the same owner, ten minutes), trades the code, reads
 * which store it is and saves it. Answers the notice Settings shows. Never
 * logs the code or a token.
 */
export async function finishSignIn(
  input: Who & {
    state: string | null
    cookie: string | null
    code: string | null
    issuer: string | null
    cancelled: boolean
    fetcher?: Fetcher
  }
): Promise<string> {
  const { db, config, state, cookie, code, fetcher = fetch } = input
  if (
    !state ||
    !cookie ||
    !stateShape.test(state) ||
    !stateShape.test(cookie) ||
    !timingSafeEqual(Buffer.from(state), Buffer.from(cookie))
  )
    return 'shopify-failed'
  const consumed = await shopifyRpc(db)('consume_shopify_sign_in', {
    t: input.tenantId,
    actor: input.userId,
    state_hash: hash(state)
  })
  const found = pending.safeParse(consumed.data)
  if (consumed.error || !found.success) return 'shopify-failed'
  if (input.cancelled) return 'shopify-cancelled'
  const p = found.data
  // An answer from another sign-in server is never traded (RFC 9207).
  if (input.issuer && input.issuer !== p.issuer) return 'shopify-failed'
  if (!code || code.length > 5000) return 'shopify-failed'
  try {
    const { tokens, expiresAt, scopes } = await tradeCode(
      config,
      {
        clientId: p.clientId,
        clientSecret: p.clientSecret,
        tokenEndpoint: p.tokenEndpoint
      },
      { code, verifier: p.verifier, redirectUri: p.redirectUri },
      fetcher
    )
    const shop = await readShop(
      new ShopifySignInStore(config.endpoint, tokens.accessToken, fetcher)
    )
    const saved = await saveStore(db, {
      tenantId: input.tenantId,
      userId: input.userId,
      read: {
        kind: 'sign_in',
        live: true,
        shop,
        keyHint: null,
        canWrite: scopes.some((s) => s.startsWith('write_')),
        expiresAt,
        payload: tokens
      }
    })
    if (!saved) return 'shopify-failed'
    const brand = await db
      .from('brand_profiles')
      .select('domain')
      .eq('tenant_id', input.tenantId)
      .maybeSingle()
    return otherBrand(shop, brand.data?.domain ?? '')
      ? 'shopify-other-store'
      : 'shopify-connected'
  } catch (error) {
    logger.warn('Shopify sign-in failed', {
      code: error instanceof ShopifyError ? error.kind : 'unknown'
    })
    return 'shopify-failed'
  }
}
