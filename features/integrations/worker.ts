import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import { reportingJobKinds, runReportingJob } from '@/features/reporting/worker'
import {
  referenceJobKinds,
  runReferenceJob
} from '@/features/competitors/references/worker'
import { classifyFailure } from './failures'

/**
 * The scheduled workspace jobs, on sample providers only: the daily health
 * check and result digest, and the sample brands' emails and playbooks
 * (following a `.example` brand on Inspiration). Everything real (inbox,
 * plans, email builds, Klaviyo) runs on its own path in the jobs route.
 * A job of a kind nothing starts any more fails once and is retried no
 * further than `claim_job` allows.
 */
export async function runFixtureJobs(
  db: SupabaseClient<Database>,
  tenantId: string,
  limit = 4
) {
  if (process.env.ADAPTER_MODE === 'real')
    throw new Error('Live providers are disabled for this build.')
  const recovered = await db.rpc('recover_expired_usage', { t: tenantId })
  if (recovered.error) throw recovered.error
  const health = await db.rpc('enqueue_health_check', { t: tenantId })
  if (health.error) throw health.error
  const digest = await db.rpc('enqueue_daily_result_digest', { t: tenantId })
  if (digest.error) throw digest.error
  let processed = 0
  for (let n = 0; n < Math.min(limit, 4); n++) {
    const claimed = await db.rpc('claim_job', { t: tenantId })
    if (claimed.error) throw claimed.error
    const job = claimed.data?.[0]
    if (!job) break
    if (!job.lease_token) throw new Error('Job lease missing')
    try {
      const budgetFeature =
        job.kind === 'playbook.synthesize'
          ? 'playbook'
          : job.kind === 'learning.synthesize'
            ? 'learning'
            : null
      if (budgetFeature) {
        const reservation = await db.rpc('reserve_fixture_usage', {
          t: tenantId,
          operation: job.id,
          feature: budgetFeature,
          estimate: 2000
        })
        if (reservation.error) throw reservation.error
      }
      if (reportingJobKinds.includes(job.kind)) {
        await runReportingJob(db, job)
      } else if (job.kind === 'ops.health') {
        const r = await db.rpc('finish_health_check', {
          job: job.id,
          lease: job.lease_token
        })
        if (r.error) throw r.error
      } else if (referenceJobKinds.includes(job.kind)) {
        await runReferenceJob(db, job)
      } else throw new Error('Unsupported job kind')
      processed++
    } catch (error) {
      const failed = await db.rpc('fail_job', {
        job: job.id,
        lease: job.lease_token,
        failure: classifyFailure(error)
      })
      if (failed.error)
        throw new Error('Job failed; lease recovery is required.')
    }
  }
  return processed
}
