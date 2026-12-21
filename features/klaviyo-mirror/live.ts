import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import { resultsSourceFor } from '@/features/klaviyo/results/live'
import { runMirrorSchedule, syncOnDemand, type SyncOutcome } from './run'

type Db = SupabaseClient<Database>

/** One Klaviyo request from the Campaigns page waits this long at most. */
export const onDemandCallMs = 8_000
/** An on-demand pull starts no new request after this (the owner waits). */
export const onDemandBudgetMs = 20_000
/** The hourly route stops starting pulls well inside its 60 s. */
export const scheduleBudgetMs = 48_000

/**
 * The workspace's own Klaviyo account with its stored key, only while the
 * owner's `KLAVIYO_MODE=live` is on and the workspace is connected live
 * (the same source the results sync reads). Reads only.
 */
export function pullCampaignsNow(
  db: Db,
  tenantId: string,
  force: boolean,
  env: NodeJS.ProcessEnv = process.env
): Promise<SyncOutcome> {
  return syncOnDemand(db, tenantId, force, {
    sourceFor: (t) => resultsSourceFor(db, t, env, onDemandCallMs),
    deadline: Date.now() + onDemandBudgetMs
  })
}

/** The hourly run as the route does it. */
export function runCampaignMirror(
  db: Db,
  env: NodeJS.ProcessEnv = process.env
) {
  return runMirrorSchedule(db, {
    sourceFor: (t) => resultsSourceFor(db, t, env),
    deadline: Date.now() + scheduleBudgetMs
  })
}
