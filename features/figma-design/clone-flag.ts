import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database, Json } from '@/lib/supabase/database.types'
import { figmaTable, figmaRpc, type FigmaJob } from './jobs'
import { cloneGateReportSchema } from './clone-gate-report'
import type { ClonePipelineProblem } from './clone-plan-checks'
/** Preserve precise, tenant-owned failures for the normal GROS campaign status screen. */
export async function flagMeasuredClone(
  db: SupabaseClient<Database>,
  job: FigmaJob,
  problems: ClonePipelineProblem[],
  sections: { id: string; index: number }[]
) {
  if (!problems.length) throw Error('clone_flag_requires_failed_gate')
  if (!job.lease_token) throw Error('clone_flag_lost_lease')
  const report = cloneGateReportSchema.parse(
    problems.map((p) => ({
      gate: p.gate,
      sectionIds: sections
        .filter((s) => s.index === p.sectionIndex)
        .map((s) => s.id),
      elementIds: p.elementIds,
      reason: p.reason,
      step: p.step
    }))
  )
  const updated = await figmaTable(db)
    .update({ request: { ...job.request, clonePlanGates: report } as Json })
    .eq('id', job.id)
    .eq('tenant_id', job.tenant_id)
    .eq('state', 'leased')
    .eq('lease_token', job.lease_token)
    .select('id')
    .maybeSingle()
  if (updated.error || !updated.data) throw Error('clone_flag_lost_lease')
  const done = await figmaRpc(db)('finish_figma_design', {
    job: job.id,
    lease: job.lease_token!,
    outcome: 'failed',
    output: {
      error:
        'The measured clone needs review. See the section gate failures below.'
    }
  })
  if (done.error) throw Error('clone_flag_completion_lost_lease')
  return { status: 'flagged', problems: report }
}
