import 'server-only'
import { z } from 'zod'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database, Json } from '@/lib/supabase/database.types'
import { figmaRpc } from './jobs'
import type { FigmaJob } from './jobs'
export const cloneDesignBudgetSchema = z.strictObject({
  ceilingMicro: z.int().nonnegative(),
  actualMicro: z.int().nonnegative(),
  heldMicro: z.int().nonnegative(),
  remainingMicro: z.int().nonnegative()
})
export async function readCloneDesignBudget(
  db: SupabaseClient<Database>,
  job: FigmaJob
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

export const cloneDesignBudgetPauseSchema = cloneDesignBudgetSchema.extend({
  requiredMicro: z.int().positive()
})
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
