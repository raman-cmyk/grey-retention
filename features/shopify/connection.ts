import 'server-only'
import { z } from 'zod'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import { logger } from '@/lib/logger'
import { ShopifyError, ownerFixes } from '@/lib/providers/shopify/errors'
import {
  ShopifyKeyStore,
  shopDomainPattern,
  type ShopifyStore
} from '@/lib/providers/shopify/key-store'
import { ShopifySignInStore } from '@/lib/providers/shopify/sign-in-store'
import {
  SampleShopifyStore,
  sampleShop
} from '@/lib/providers/shopify/sample-store'
import { shopifyMode, signInConfig } from './mode'
import { shopifyRpc } from './rpc'
import { renewTokens, signInTokens } from './oauth'

type Db = SupabaseClient<Database>

const keyPayload = z.object({ clientId: z.string(), clientSecret: z.string() })
const connection = z
  .object({
    live: z.boolean(),
    shopDomain: z.string().regex(shopDomainPattern),
    currency: z.string(),
    revision: z.number().int(),
    renew: z.boolean()
  })
  .and(
    z.discriminatedUnion('kind', [
      z.object({ kind: z.literal('key'), payload: keyPayload }),
      z.object({ kind: z.literal('sign_in'), payload: signInTokens })
    ])
  )

/** A workspace's connected store, ready to be asked. */
export type OpenStore = {
  store: ShopifyStore
  /** Its `.myshopify.com` address. */
  domain: string
  live: boolean
  currency: string
  revision: number
}

/**
 * The workspace's connected store with its stored key or sign-in, only
 * while the owner's switch is on; null when there is none to read (not
 * connected, or the owner must connect again). Throws when there is one
 * that cannot be opened right now. The service client only: the key never
 * leaves the server.
 */
export async function openStore(
  db: Db,
  tenantId: string,
  options: {
    env?: NodeJS.ProcessEnv
    /** Shopify's pace is waited for until then. */
    waitUntil?: number
    timeoutMs?: number
  } = {}
): Promise<OpenStore | null> {
  const env = options.env ?? process.env
  const mode = shopifyMode(env)
  if (mode === 'off') return null
  const read = await shopifyRpc(db)('read_shopify_connection', { t: tenantId })
  if (read.error) throw new Error('Shopify connection unavailable')
  if (!read.data) return null
  // Another run is renewing the sign-in this very moment.
  if ((read.data as { busy?: unknown }).busy === true)
    throw new ShopifyError('unavailable')
  const parsed = connection.safeParse(read.data)
  if (!parsed.success || parsed.data.live !== (mode === 'live')) return null
  const c = parsed.data
  let revision = c.revision
  const opened = (store: ShopifyStore): OpenStore => ({
    store,
    domain: c.shopDomain,
    live: c.live,
    currency: c.currency,
    revision
  })
  if (!c.live) {
    const brand = await db
      .from('brand_profiles')
      .select('domain')
      .eq('tenant_id', tenantId)
      .maybeSingle()
    return c.shopDomain === sampleShop.domain
      ? opened(new SampleShopifyStore(brand.data?.domain || undefined))
      : null
  }
  if (c.kind === 'key')
    return opened(
      new ShopifyKeyStore(
        { domain: c.shopDomain, ...c.payload },
        { waitUntil: options.waitUntil, timeoutMs: options.timeoutMs }
      )
    )
  const config = signInConfig(env)
  if (!config) return null
  let tokens = c.payload
  if (c.renew) {
    let fresh: Awaited<ReturnType<typeof renewTokens>>
    try {
      fresh = await renewTokens(config, tokens)
    } catch (error) {
      const how = await storeFailed(
        db,
        tenantId,
        c.revision,
        error,
        'Shopify sign-in'
      )
      if (how === 'expired') return null
      throw error
    }
    const saved = await shopifyRpc(db)('renew_shopify_sign_in', {
      t: tenantId,
      expected: c.revision,
      payload: fresh.tokens,
      expires: fresh.expiresAt
    })
    if (saved.error || typeof saved.data !== 'number')
      throw new ShopifyError('unavailable')
    revision = saved.data
    tokens = fresh.tokens
  }
  return opened(
    new ShopifySignInStore(
      config.endpoint,
      tokens.accessToken,
      fetch,
      options.timeoutMs
    )
  )
}

/**
 * A failed read: a refused key or sign-in marks the connection for the
 * owner (told once); anything else is only logged and tried again later.
 * Never logs the key or what the store said.
 */
export async function storeFailed(
  db: Db,
  tenantId: string,
  revision: number,
  error: unknown,
  label: string
): Promise<'expired' | 'failed'> {
  const kind = error instanceof ShopifyError ? error.kind : 'unknown'
  logger.warn(`${label}: Shopify could not be read`, {
    kind,
    status: error instanceof ShopifyError ? (error.details.status ?? 0) : 0,
    code:
      error instanceof ShopifyError ? (error.details.code ?? 'none') : 'none'
  })
  if (!(error instanceof ShopifyError) || !ownerFixes.includes(error.kind))
    return 'failed'
  const expired = await shopifyRpc(db)('expire_shopify_connection', {
    t: tenantId,
    expected: revision
  })
  if (expired.error) logger.warn(`${label}: Shopify not marked as refused`)
  return 'expired'
}

const status = z.union([
  z.object({ connected: z.literal(false) }),
  z.object({
    connected: z.literal(true),
    kind: z.enum(['key', 'sign_in']),
    live: z.boolean(),
    status: z.enum(['connected', 'expired']),
    shopName: z.string(),
    shopDomain: z.string(),
    keyHint: z.string().nullable(),
    canWrite: z.boolean(),
    connectedAt: z.string(),
    checkedAt: z.string().nullable()
  })
])
export type ShopifyStatus = z.infer<typeof status>

/** The Shopify card in Settings: never the key. Null: could not be read. */
export type ShopifySettings = {
  mode: 'live' | 'sample' | 'off'
  /** Signing in is offered as well as the store's own key. */
  signIn: boolean
  status: ShopifyStatus | null
}

/** Whether there is a store to ask, for the server's own work. */
export async function storeConnected(
  db: Db,
  tenantId: string,
  env: NodeJS.ProcessEnv = process.env
): Promise<boolean> {
  const { mode, status } = await shopifySettings(db, tenantId, env)
  return (
    status?.connected === true &&
    status.status === 'connected' &&
    status.live === (mode === 'live')
  )
}

export async function shopifySettings(
  db: Db,
  tenantId: string,
  env: NodeJS.ProcessEnv = process.env
): Promise<ShopifySettings> {
  const mode = shopifyMode(env)
  if (mode === 'off') return { mode, signIn: false, status: null }
  const read = await shopifyRpc(db)('shopify_status', { t: tenantId })
  return {
    mode,
    signIn: signInConfig(env) !== null,
    status: read.error ? null : (status.safeParse(read.data).data ?? null)
  }
}
