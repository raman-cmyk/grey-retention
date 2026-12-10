import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import { adLibraryFor, type AdLibrary } from '@/lib/providers/ad-library'
import {
  metaAccountLibrary,
  metaClient,
  metaConfig
} from '@/lib/providers/meta-ads'
import { metaRpc, readMetaConnection } from '@/features/meta-ads/connection'
import { cappedEnv, jobFailure, siteAsk, siteCallTimeoutMs } from '../site/live'
import { readBrandAds, type AdsRun } from './worker'

type Db = SupabaseClient<Database>
type Job = Database['public']['Tables']['job_runs']['Row']

/**
 * The brand's own connected Meta ad account as the live library
 * (META-ADS-001): when Meta is set up and the owner connected an account
 * not yet refused; else null. A connection that cannot be read throws (the
 * read is tried again).
 */
export async function connectedAdLibrary(
  db: Db,
  tenantId: string,
  env: NodeJS.ProcessEnv = process.env
): Promise<AdLibrary | null> {
  const config = metaConfig(env)
  if (!config) return null
  const connection = await readMetaConnection(db, tenantId)
  // A login past its date is still tried: Meta's refusal marks it expired,
  // so the owner is asked to connect again.
  if (!connection || !connection.account || connection.status !== 'connected')
    return null
  return metaAccountLibrary({
    client: metaClient(config),
    token: connection.token,
    account: connection.account,
    onExpired: () =>
      Promise.resolve(
        metaRpc(db)('expire_meta_connection', {
          t: tenantId,
          expected: connection.revision
        })
      )
  })
}

/**
 * One ads read as the readers' run does it, by the mode it was started in:
 * the sample ads for a synthetic brand; for a real brand its connected Meta
 * ad account (META-ADS-001), else none (`not_set_up`); the Ads analyst on
 * the workspace's own budget, every model call capped at
 * `siteCallTimeoutMs`.
 */
export async function runAdsReadingJob(
  db: Db,
  job: Job,
  env: NodeJS.ProcessEnv = process.env
): Promise<AdsRun> {
  const capped = cappedEnv(env)
  try {
    // A live read uses the brand's connected ad account.
    const account =
      (job.input as { mode?: unknown } | null)?.mode === 'live'
        ? await connectedAdLibrary(db, job.tenant_id, env)
        : null
    return await readBrandAds(db, job, {
      library: (mode) =>
        (mode === 'live' ? account : null) ?? adLibraryFor(mode),
      askFor: siteAsk(db, job.tenant_id, capped),
      callMs: siteCallTimeoutMs
    })
  } catch (error) {
    throw jobFailure(error)
  }
}
