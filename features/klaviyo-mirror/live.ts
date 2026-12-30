import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import { resultsSourceFor } from '@/features/results/live'
import { checkKlaviyoDeletions } from '@/features/campaign-workspace/removal-check'
import { readEmailLooks } from './looks'
import {
  runMirrorSchedule,
  syncOnDemand,
  type SyncDeps,
  type SyncOutcome
} from './run'

type Db = SupabaseClient<Database>

/** One Klaviyo request from the Campaigns page waits this long at most. */
export const onDemandCallMs = 8_000
/** An on-demand pull starts no new request after this (the owner waits). */
export const onDemandBudgetMs = 20_000
/** The hourly route stops starting pulls well inside its 60 s. */
export const scheduleBudgetMs = 48_000

const settleWith =
  (db: Db): SyncDeps['settle'] =>
  (tenantId, client, listed, more) =>
    checkKlaviyoDeletions(db, client, tenantId, { listed, more })

const looksWith =
  (db: Db): SyncDeps['looks'] =>
  (tenantId, client, templates, more) =>
    readEmailLooks(db, tenantId, client, templates, more)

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
    settle: settleWith(db),
    looks: looksWith(db),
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
    settle: settleWith(db),
    looks: looksWith(db),
    deadline: Date.now() + scheduleBudgetMs
  })
}
