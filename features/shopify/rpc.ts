import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'

/**
 * The commands of migration 20261229100000 (a local type overlay until the
 * generated types are regenerated). All but the last two are for the
 * service client only; the last is for members and the server.
 */
type ShopifyFunctions = {
  begin_shopify_check: { t: string; actor: string }
  begin_shopify_sign_in: {
    t: string
    actor: string
    state_hash: string
    payload: unknown
  }
  consume_shopify_sign_in: { t: string; actor: string; state_hash: string }
  save_shopify_connection: {
    t: string
    actor: string
    connection: unknown
    payload: unknown
  }
  renew_shopify_sign_in: {
    t: string
    expected: number
    payload: unknown
    expires: string
  }
  read_shopify_connection: { t: string }
  expire_shopify_connection: { t: string; expected: number }
  claim_shopify_checks: { want_live: boolean; lim: number }
  record_shopify_check: {
    t: string
    expected: number
    /** null: only codes were asked about. */
    stock: unknown
    codes: unknown
  }
  disconnect_shopify: { t: string }
  shopify_status: { t: string }
}

type ShopifyRpc = <F extends keyof ShopifyFunctions>(
  fn: F,
  args: ShopifyFunctions[F]
) => PromiseLike<{
  /** Unchecked: each caller checks what it uses. */
  data: unknown
  error: { code?: string; message?: string } | null
}>

export const shopifyRpc = (db: SupabaseClient<Database>) =>
  db.rpc.bind(db) as unknown as ShopifyRpc
