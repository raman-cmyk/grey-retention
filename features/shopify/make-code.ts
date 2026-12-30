import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import { logger } from '@/lib/logger'
import { ShopifyError } from '@/lib/providers/shopify/errors'
import { makeCode, type NewCode } from '@/lib/providers/shopify/make-code'
import { openStore, shopifySettings, storeFailed } from './connection'

type Db = SupabaseClient<Database>

/**
 * OFFER-CODES-001: whether GROS can offer to make a code. `make`: a store is
 * connected with its own key (whether that key may, Shopify says when it is
 * asked; signing in only reads). `connect`: the owner can connect one first.
 * `off`: no store can be connected here.
 */
export type StoreCodes = 'make' | 'connect' | 'off'
export async function storeCodes(
  db: Db,
  tenantId: string,
  env: NodeJS.ProcessEnv = process.env
): Promise<StoreCodes> {
  const { mode, status } = await shopifySettings(db, tenantId, env)
  if (mode === 'off') return 'off'
  return status?.connected === true &&
    status.status === 'connected' &&
    status.kind === 'key' &&
    status.live === (mode === 'live')
    ? 'make'
    : 'connect'
}

const callMs = 8_000
const again = 'Press again in a minute: a code is never made twice.'

/**
 * Makes the code in the brand's own store, after the caller checked who asks
 * and what they allow. Null: it works in the store now. Else what is wrong,
 * in the owner's words.
 */
export async function makeStoreCode(
  db: Db,
  tenantId: string,
  wanted: NewCode,
  open: typeof openStore = openStore
): Promise<string | null> {
  let store: Awaited<ReturnType<typeof openStore>> = null
  try {
    store = await open(db, tenantId, {
      waitUntil: Date.now() + callMs,
      timeoutMs: callMs
    })
    if (!store)
      return 'Shopify is not connected, so GROS can’t make the code. The owner connects it in Settings, Connections.'
    if (!store.store.change)
      return 'Signing in with Shopify lets GROS only read your store. To make codes, connect with your store’s own key in Settings, Connections.'
    const answer = await makeCode(store.store, wanted)
    if (answer.state === 'made') return null
    if (answer.state === 'refused')
      return `Shopify did not take ${wanted.code}. No code was made. Try another name.`
    const { state, percent } = answer.now
    return `Your store already has another code named ${wanted.code}${
      state === 'ended'
        ? ', which has ended'
        : percent !== null
          ? `, for ${percent}% off`
          : ''
    }. Choose another name.`
  } catch (error) {
    if (!(error instanceof ShopifyError)) {
      logger.warn('Shopify code not made')
      return `We could not reach Shopify just now. ${again}`
    }
    // Reading still works without this permission: the connection stays.
    if (error.kind === 'missing_access') {
      logger.warn('Shopify code: the key may not make codes')
      return 'Your Shopify app may not make codes yet. In Shopify’s Dev Dashboard, make a new version of the app that also has write_discounts, release it, and approve it on your store. Then press again.'
    }
    const how = store
      ? await storeFailed(db, tenantId, store.revision, error, 'Shopify code')
      : 'failed'
    if (how === 'expired')
      return 'Shopify stopped accepting the connection. The owner connects it again in Settings, Connections. No code was made.'
    return error.kind === 'rate_limited'
      ? 'Shopify asked us to slow down. No code was made. Wait a minute, then press again.'
      : `Shopify did not answer clearly. ${again}`
  }
}
