import 'server-only'
import { createHash, timingSafeEqual } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import { logger } from '@/lib/logger'
import { MetaError, type MetaClient } from '@/lib/providers/meta-ads'
import { metaRpc } from './connection'

type Db = SupabaseClient<Database>

const stateShape = /^[A-Za-z0-9_-]{43}$/

/**
 * META-ADS-001: finishes the owner's Facebook sign-in. Checks the state
 * against the cookie and the database (once, the same owner, ten
 * minutes), trades the code for a long-lived token, keeps it, and picks
 * the ad account when there is only one active. Answers the notice
 * Settings shows. Never logs the code or the token.
 */
export async function finishMetaSignIn(input: {
  db: Db
  client: MetaClient
  tenantId: string
  userId: string
  state: string | null
  cookie: string | null
  code: string | null
  cancelled: boolean
  redirectUri: string
}): Promise<string> {
  const { db, client, tenantId, userId, state, cookie, code } = input
  if (
    !state ||
    !cookie ||
    !stateShape.test(state) ||
    !stateShape.test(cookie) ||
    !timingSafeEqual(Buffer.from(state), Buffer.from(cookie))
  )
    return 'meta-failed'
  const rpc = metaRpc(db)
  const consumed = await rpc('consume_meta_oauth', {
    t: tenantId,
    actor: userId,
    state_hash: createHash('sha256').update(state).digest('hex')
  })
  if (consumed.error || consumed.data !== true) return 'meta-failed'
  if (input.cancelled) return 'meta-cancelled'
  if (!code || code.length > 5000) return 'meta-failed'
  try {
    const { token, expiresAt } = await client.exchange(code, input.redirectUri)
    const me = await client.me(token)
    const saved = await rpc('save_meta_connection', {
      t: tenantId,
      actor: userId,
      meta_user: me.id,
      token,
      expires: expiresAt
    })
    if (saved.error) return 'meta-failed'
    const accounts = (await client.adAccounts(token)).filter((a) => a.active)
    if (!accounts.length) return 'meta-no-accounts'
    if (accounts.length > 1) return 'meta-choose'
    const [only] = accounts
    const chosen = await rpc('choose_meta_ad_account', {
      t: tenantId,
      actor: userId,
      account: only!.id,
      account_name: only!.name,
      account_currency: only!.currency
    })
    return chosen.error ? 'meta-choose' : 'meta-connected'
  } catch (error) {
    logger.warn('Meta sign-in failed', {
      code: error instanceof MetaError ? error.code : 'unknown'
    })
    return 'meta-failed'
  }
}
