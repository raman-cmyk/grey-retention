import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import { KlaviyoError, klaviyoClient } from '@/lib/providers/klaviyo/client'
import { klaviyoMode, revisionOk } from './live-klaviyo'

/** Existing live credentials for reads only; draft-writing switches do not apply. */
export async function klaviyoReader(
  db: SupabaseClient<Database>,
  tenantId: string,
  env: Record<string, string | undefined> = process.env
) {
  if (klaviyoMode(env) !== 'live') return null
  if (!revisionOk(env))
    throw new KlaviyoError('unavailable', { endpoint: 'revision' })
  // This worker-only command checks the active tenant and live connection.
  const { data, error } = await db.rpc('klaviyo_api_key', { t: tenantId })
  if (error) throw error
  return data ? klaviyoClient(data, { timeoutMs: 6_000, maxWaits: 0 }) : null
}
