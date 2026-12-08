import 'server-only'
import { z } from 'zod'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database, Json } from '@/lib/supabase/database.types'

/**
 * META-ADS-001: the brand's connected Meta ad account, through the
 * commands of migration 20260914090141 (a local type overlay until the
 * generated types are regenerated). The token only ever leaves the
 * database for the server's own reads; pages get `metaAdsStatus`.
 */
type Db = SupabaseClient<Database>

type MetaFunctions = {
  begin_meta_oauth: {
    Args: { t: string; actor: string; state_hash: string }
    Returns: undefined
  }
  consume_meta_oauth: {
    Args: { t: string; actor: string; state_hash: string }
    Returns: boolean
  }
  save_meta_connection: {
    Args: {
      t: string
      actor: string
      meta_user: string
      token: string
      expires: string | null
    }
    Returns: undefined
  }
  choose_meta_ad_account: {
    Args: {
      t: string
      actor: string
      account: string
      account_name: string
      account_currency: string | null
    }
    Returns: string | null
  }
  read_meta_connection: { Args: { t: string }; Returns: Json }
  expire_meta_connection: {
    Args: { t: string; expected: number }
    Returns: undefined
  }
  disconnect_meta_ads: { Args: { t: string }; Returns: undefined }
  meta_ads_status: { Args: { t: string }; Returns: Json }
}

type MetaRpc = <F extends keyof MetaFunctions>(
  fn: F,
  args: MetaFunctions[F]['Args']
) => PromiseLike<{
  data: MetaFunctions[F]['Returns'] | null
  error: { code?: string; message?: string } | null
}>

export const metaRpc = (db: Db) => db.rpc.bind(db) as unknown as MetaRpc

const connectionSchema = z.object({
  token: z.string().min(20),
  account: z
    .string()
    .regex(/^[0-9]{1,30}$/)
    .nullable(),
  currency: z.string().nullable(),
  status: z.enum(['connected', 'expired']),
  expiresAt: z.string().nullable(),
  revision: z.number().int()
})
export type MetaConnection = z.infer<typeof connectionSchema>

/**
 * The worker's view of the connection (service client only): null when
 * there is none; throws when it could not be read (a read tries again).
 */
export async function readMetaConnection(
  db: Db,
  tenantId: string
): Promise<MetaConnection | null> {
  const r = await metaRpc(db)('read_meta_connection', { t: tenantId })
  if (r.error) throw new Error('Meta connection unavailable')
  if (!r.data) return null
  return connectionSchema.safeParse(r.data).data ?? null
}

export const metaStatusSchema = z.union([
  z.object({ connected: z.literal(false) }),
  z.object({
    connected: z.literal(true),
    status: z.enum(['connected', 'expired']),
    accountId: z.string().nullable(),
    accountName: z.string().nullable(),
    currency: z.string().nullable(),
    connectedAt: z.string(),
    expiresAt: z.string().nullable()
  })
])
export type MetaAdsStatus = z.infer<typeof metaStatusSchema>

/** What a member may see: the account, never the token. Null on failure. */
export async function metaAdsStatus(
  db: Db,
  tenantId: string
): Promise<MetaAdsStatus | null> {
  const r = await metaRpc(db)('meta_ads_status', { t: tenantId })
  if (r.error) return null
  return metaStatusSchema.safeParse(r.data).data ?? null
}
