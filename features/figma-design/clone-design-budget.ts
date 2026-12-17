import 'server-only'
import { cloneDesignBudgetSchema } from './clone-budget-schema'
export {
  cloneDesignBudgetSchema,
  cloneDesignBudgetPauseSchema
} from './clone-budget-schema'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database, Json } from '@/lib/supabase/database.types'
import { figmaRpc } from './jobs'
import type { FigmaJob } from './jobs'
export async function readCloneDesignBudget(
  db: SupabaseClient<Database>,
  job: Pick<FigmaJob, 'tenant_id' | 'consumer_id'>
) {
  const rpc = db.rpc.bind(db) as unknown as (
      name: 'reference_design_usage_status',
      args: { t: string; design: string }
    ) => PromiseLike<{ data: Json | null; error: unknown }>,
    result = await rpc('reference_design_usage_status', {
      t: job.tenant_id,
      design: job.consumer_id
    })
  if (result.error) throw Error('clone_budget_status_unavailable')
  return cloneDesignBudgetSchema.parse(result.data)
}

/** Release a budget-blocked lease without discarding the job or its receipts. The ordinary claim gate resumes it only after real headroom exists. */
export async function ensureCloneDesignBudget(
  db: SupabaseClient<Database>,
  job: FigmaJob,
  requiredMicro: number
) {
  let budget = await readCloneDesignBudget(db, job)
  if (requiredMicro <= budget.remainingMicro) return budget
  if (!job.lease_token) throw Error('clone_budget_lease_missing')
  const pause = await figmaRpc(db)('pause_figma_design_budget', {
    job: job.id,
    lease: job.lease_token,
    required_micro: requiredMicro
  })
  if (pause.error) throw Error('clone_budget_pause_failed')
  if (pause.data === true)
    throw Error(
      'clone_budget_paused:' + requiredMicro + ':' + budget.remainingMicro
    )
  budget = await readCloneDesignBudget(db, job)
  if (requiredMicro > budget.remainingMicro)
    throw Error('clone_budget_status_changed')
  return budget
}
