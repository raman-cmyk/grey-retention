import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'

/** The daily result digest and the learning step it starts. */
export const reportingJobKinds = ['reports.digest', 'learning.synthesize']
export async function runReportingJob(
  db: SupabaseClient<Database>,
  job: Database['public']['Tables']['job_runs']['Row']
) {
  const r =
    job.kind === 'reports.digest'
      ? await db.rpc('finish_result_digest', {
          job: job.id,
          lease: job.lease_token!
        })
      : await db.rpc('finish_learning_job', {
          job: job.id,
          lease: job.lease_token!
        })
  if (r.error) throw r.error
}
