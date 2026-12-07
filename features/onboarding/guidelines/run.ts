import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import { SupabaseBudgetLedger } from '@/features/ai/budget-ledger'
import { runAi } from '@/features/ai/run'
import { aiTakesPictures, cappedAiEnv } from '@/features/ai/setup'
import {
  SupabaseMemoryStore,
  SupabaseRunLog
} from '@/features/agents/supabase-stores'
import {
  guidelineLimits,
  guidelinesBucket
} from '@/features/brand-data/guidelines'
import { classifyFailure } from '@/features/integrations/failures'
import { agentAsk } from '@/features/intelligence/passes'
import { logger } from '@/lib/logger'
import { jobFailure } from '../site/live'
import { readGuidelines } from './worker'

type Db = SupabaseClient<Database>
type Job = Database['public']['Tables']['job_runs']['Row']

/**
 * BDI-004b: the guidelines readers' run, in its own route: a PDF takes
 * the model longer than the other readers' 10 seconds a call. One read at
 * a time, each file's call capped at `guidelinesCallMs`; a file is started
 * only while its call still ends inside the route's time. A read that
 * fails is recorded on its job (tried again later, at most four tries).
 * It never throws.
 */

/** The longest one PDF's model call may take. */
export const guidelinesCallMs = 30_000
/** The route's time (`maxDuration`) and what is kept free for the database. */
export const guidelinesRouteMs = 120_000
const marginMs = 8_000

export type GuidelinesReadersRun =
  | { state: 'done'; reads: number; failed: number }
  | { state: 'failed'; code: string }

type Claim = {
  rpc(fn: 'claim_guidelines_reading'): PromiseLike<{
    data: Job[] | null
    error: { code?: string } | null
  }>
}

export async function runGuidelinesReadings(
  db: Db,
  options: {
    env?: NodeJS.ProcessEnv
    now?: () => number
    read?: (db: Db, job: Job, timeLeft: () => boolean) => Promise<unknown>
  } = {}
): Promise<GuidelinesReadersRun> {
  const now = options.now ?? Date.now
  const started = now()
  const env = cappedAiEnv(
    'review',
    options.env ?? process.env,
    guidelinesCallMs
  )
  const timeLeft = () =>
    now() - started + guidelinesCallMs + marginMs <= guidelinesRouteMs
  // A read is claimed only while all its files' calls still fit.
  const claimLeft = () =>
    now() - started + guidelineLimits.files * guidelinesCallMs + marginMs <=
    guidelinesRouteMs
  // Only a real model that takes files reads a PDF.
  const live = aiTakesPictures('review', env)
  const read =
    options.read ??
    ((d: Db, job: Job, left: () => boolean) =>
      readGuidelines(d, job, {
        ask: live
          ? agentAsk({
              ai: (call) =>
                runAi(call, { ledger: new SupabaseBudgetLedger(d), env }),
              memory: new SupabaseMemoryStore(d),
              log: new SupabaseRunLog(d),
              tenantId: job.tenant_id
            })
          : null,
        download: async (path) => {
          const file = await d.storage.from(guidelinesBucket).download(path)
          return file.error || !file.data
            ? null
            : new Uint8Array(await file.data.arrayBuffer())
        },
        timeLeft: left
      }))
  const run = { state: 'done' as const, reads: 0, failed: 0 }
  try {
    while (claimLeft()) {
      const claimed = await (db as unknown as Claim).rpc(
        'claim_guidelines_reading'
      )
      if (claimed.error) throw claimed.error
      const job = claimed.data?.[0]
      if (!job) break
      try {
        await read(db, job, timeLeft)
        run.reads++
      } catch (error) {
        run.failed++
        const failed = await db.rpc('fail_job', {
          job: job.id,
          lease: job.lease_token!,
          failure: classifyFailure(jobFailure(error))
        })
        if (failed.error)
          logger.warn('Guidelines read failure not recorded', {
            code: failed.error.code ?? 'unknown'
          })
      }
    }
    logger.info('Guidelines readers run finished', run)
    return run
  } catch (error) {
    const code = (error as { code?: string }).code ?? 'guidelines_run_error'
    logger.error('Guidelines readers run failed', { code })
    return { state: 'failed', code }
  }
}
