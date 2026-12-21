import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import { cloneDesignProvider } from './clone-design-provider'
import type { FigmaJob } from './jobs'
import type { MeasuredReferenceSection } from './clone-measure-reference'
import {
  bindMeasuredAnalysis,
  measuredReferenceAnalyst
} from './clone-reference-analysis'
/** Recover a recorded successful provider answer after local validation/checkpoint failure; never repeat its paid call. */
export async function recordedMeasuredAnalysis(
  db: SupabaseClient<Database>,
  job: FigmaJob,
  section: MeasuredReferenceSection,
  callerKey: string,
  includeLegacy = true,
  definition = measuredReferenceAnalyst
) {
  const legacy = 'clone:' + job.id + ':analyse:' + section.id
  const r = await db
    .from('agent_runs')
    .select('output')
    .eq('tenant_id', job.tenant_id)
    .eq('agent', definition.name)
    .eq('version', definition.version)
    .eq('provider', cloneDesignProvider(job.request))
    .eq('verdict', 'ok')
    .in('caller_key', [
      ...new Set(includeLegacy ? [callerKey, legacy] : [callerKey])
    ])
    .order('created_at', { ascending: false })
    .limit(2)
  if (r.error) throw Error('clone_recorded_analysis_unavailable')
  if (r.data?.length !== 1) return null
  return measuredReferenceAnalyst.output.parse(r.data[0].output)
}

export async function recoverMeasuredAnalysis(
  db: SupabaseClient<Database>,
  job: FigmaJob,
  section: MeasuredReferenceSection,
  callerKey: string,
  definition = measuredReferenceAnalyst,
  scopeIds?: string[]
) {
  const raw = await recordedMeasuredAnalysis(
    db,
    job,
    section,
    callerKey,
    !callerKey.includes(':repair:') && !scopeIds,
    definition
  )
  return raw ? bindMeasuredAnalysis(raw, section, scopeIds).analysis : null
}
