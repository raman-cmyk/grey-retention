import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database, Json } from '@/lib/supabase/database.types'

/**
 * GROS-CREDITS-001: the credit commands of migration 20261230090000 (a
 * local type overlay until the generated types are regenerated).
 */
type CreditFunctions = {
  credit_summary: { Args: { t: string }; Returns: Json }
  /** Migration 20261231040000. */
  credit_usage: { Args: { t: string }; Returns: Json }
  admin_credit_costs: { Args: { days: number }; Returns: Json }
  start_credit_purchase: {
    Args: {
      t: string
      actor: string
      amount_minor: number
      provider: string
      livemode: boolean
    }
    Returns: string
  }
  set_credit_purchase_session: {
    Args: { purchase: string; session: string }
    Returns: undefined
  }
  complete_credit_purchase: {
    Args: {
      purchase: string
      session: string
      amount_minor: number
      currency: string
      livemode: boolean
      payment: string
    }
    Returns: boolean
  }
}

type CreditRpc = <F extends keyof CreditFunctions>(
  fn: F,
  args: CreditFunctions[F]['Args']
) => PromiseLike<{
  data: CreditFunctions[F]['Returns'] | null
  error: { code?: string; message?: string; hint?: string } | null
}>

export type CreditDb = Pick<SupabaseClient<Database>, 'rpc'>
export const creditRpc = (db: CreditDb) =>
  db.rpc.bind(db) as unknown as CreditRpc
