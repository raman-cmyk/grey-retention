import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import {
  SupabaseMemoryStore,
  SupabaseRunLog
} from '@/features/agents/supabase-stores'
import { SupabaseBudgetLedger } from '@/features/ai/budget-ledger'
import { runAi } from '@/features/ai/run'
import { aiSetup, cappedAiEnv } from '@/features/ai/setup'
import { agentAsk } from '@/features/intelligence/passes'
import { resultsSourceFor } from '@/features/results/live'
import {
  readTenantAngles,
  runAngleReads,
  type AngleReadDeps
} from './email-worker'

type Db = SupabaseClient<Database>

/** One AI call reads at most this long; one Klaviyo request at most that. */
const aiCallMs = 18_000
/** The second question compares a few short lines. */
const matchCallMs = 5_000
const klaviyoCallMs = 6_000
/** No batch starts that could pass the route's 60 s. */
export const angleRunMs = 54_000

/**
 * The workspace's own Klaviyo with its stored key, only while the owner's
 * `KLAVIYO_MODE=live` is on, and the reader on the workspace's own AI
 * budget. With the fake AI nothing is read, so a real one can read it later.
 */
const deps = (db: Db, env: NodeJS.ProcessEnv): AngleReadDeps => {
  const capped = cappedAiEnv('review', env, aiCallMs)
  const short = cappedAiEnv('review', env, matchCallMs)
  const real = aiSetup('review', capped).provider !== 'fake'
  return {
    sourceFor: (t) => resultsSourceFor(db, t, env, klaviyoCallMs),
    askFor: (tenantId, match) =>
      real
        ? agentAsk({
            ai: (call) =>
              runAi(call, {
                ledger: new SupabaseBudgetLedger(db),
                env: match ? short : capped
              }),
            memory: new SupabaseMemoryStore(db),
            log: new SupabaseRunLog(db),
            tenantId
          })
        : null,
    deadline: Date.now() + angleRunMs
  }
}

/** A real AI is set up to read past emails. */
export const angleReaderReady = (env: NodeJS.ProcessEnv = process.env) =>
  aiSetup('review', env).provider !== 'fake'

/** The hourly run as the route does it. */
export const runEmailAngles = (db: Db, env: NodeJS.ProcessEnv = process.env) =>
  runAngleReads(db, deps(db, env))

/** After the owner opens Angles: his own workspace's sent emails. */
export const readAnglesFor = (
  db: Db,
  tenantId: string,
  env: NodeJS.ProcessEnv = process.env
) => readTenantAngles(db, tenantId, deps(db, env))
