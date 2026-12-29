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
import { createImageFetcher } from '@/features/inbox/image-fetch'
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
/** ANGLE-009: reading the words on the pictures of one email. */
const lookCallMs = 15_000
/** No batch starts that could pass the route's 60 s. */
export const angleRunMs = 54_000
/** The same for the Angles page and its 300 s. */
export const angleOpenMs = 240_000

/** The pictures of a sent email, as anyone who got it opens them. */
const emailPictures = createImageFetcher({
  accept: 'image/png,image/jpeg,image/webp,image/gif',
  protocols: ['https:'],
  ports: ['443'],
  reportHttpDetails: true
})

/**
 * The workspace's own Klaviyo with its stored key, only while the owner's
 * `KLAVIYO_MODE=live` is on, and the reader on the workspace's own AI
 * budget. With the fake AI nothing is read, so a real one can read it later.
 */
const deps = (db: Db, env: NodeJS.ProcessEnv, ms: number): AngleReadDeps => {
  const capped = cappedAiEnv('review', env, aiCallMs)
  const short = cappedAiEnv('review', env, matchCallMs)
  const looking = cappedAiEnv('label', env, lookCallMs)
  const real = aiSetup('review', capped).provider !== 'fake'
  const sees = aiSetup('label', looking)
  const askWith = (tenantId: string, used: NodeJS.ProcessEnv) =>
    agentAsk({
      ai: (call) =>
        runAi(call, { ledger: new SupabaseBudgetLedger(db), env: used }),
      memory: new SupabaseMemoryStore(db),
      log: new SupabaseRunLog(db),
      tenantId
    })
  return {
    sourceFor: (t) => resultsSourceFor(db, t, env, klaviyoCallMs),
    askFor: (tenantId, match) =>
      real ? askWith(tenantId, match ? short : capped) : null,
    // OpenAI takes no pictures here (`runAi`).
    lookFor: (tenantId) =>
      sees.ready &&
      (sees.provider === 'gemini' || sees.provider === 'anthropic')
        ? { ask: askWith(tenantId, looking), fetcher: emailPictures }
        : null,
    deadline: Date.now() + ms
  }
}

/** A real AI is set up to read past emails. */
export const angleReaderReady = (env: NodeJS.ProcessEnv = process.env) =>
  aiSetup('review', env).provider !== 'fake'

/** The hourly run as the route does it. */
export const runEmailAngles = (db: Db, env: NodeJS.ProcessEnv = process.env) =>
  runAngleReads(db, deps(db, env, angleRunMs))

/** After the owner opens Angles: his own workspace's sent emails. */
export const readAnglesFor = (
  db: Db,
  tenantId: string,
  env: NodeJS.ProcessEnv = process.env
) => readTenantAngles(db, tenantId, deps(db, env, angleOpenMs))
