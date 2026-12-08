import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import { adLibraryFor } from '@/lib/providers/ad-library'
import { liveAdLibraryFrom } from '@/lib/providers/serpapi-ad-library'
import { cappedEnv, jobFailure, siteAsk, siteCallTimeoutMs } from '../site/live'
import { readBrandAds, type AdsRun } from './worker'

type Db = SupabaseClient<Database>
type Job = Database['public']['Tables']['job_runs']['Row']

/**
 * One ads read as the readers' run does it, by the mode it was started in:
 * the sample ads for a synthetic brand; for a real brand the live Ad
 * Library through SerpApi when the owner set `AD_LIBRARY_SOURCE=serpapi`
 * and `SERPAPI_API_KEY` (ADS-READ-001), else none (`not_set_up`); the Ads analyst on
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
    return await readBrandAds(db, job, {
      library: (mode) =>
        (mode === 'live' ? liveAdLibraryFrom(env) : null) ?? adLibraryFor(mode),
      askFor: siteAsk(db, job.tenant_id, capped),
      callMs: siteCallTimeoutMs
    })
  } catch (error) {
    throw jobFailure(error)
  }
}
