import 'server-only'
import type { z } from 'zod'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import { claudeDesignModel } from '@/lib/providers/anthropic'
import type { CloneDesignProvider } from './clone-design-provider'
import type { FigmaJob } from './jobs'
/** Only recorded success or a proven pre-dispatch budget rejection can resume an existing intent. Unknown dispatched calls never replay. */
export async function recoverCloneAgent<O>(
  db: SupabaseClient<Database>,
  job: FigmaJob,
  agent: { name: string; version: string; output: z.ZodType<O> },
  callerKey: string,
  provider: CloneDesignProvider | 'openai',
  retryUnbilled: () => Promise<O>,
  retryTruncated?: () => Promise<O>
) {
  const result = await db
    .from('agent_runs')
    .select('output,verdict,detail,provider,model,cost_micro')
    .eq('tenant_id', job.tenant_id)
    .eq('agent', agent.name)
    .eq('version', agent.version)
    .eq('caller_key', callerKey)
    .order('created_at', { ascending: false })
    .limit(10)
  if (result.error) throw Error('clone_agent_recovery_unavailable')
  const rows = result.data ?? [],
    success = rows.filter((r) => r.verdict === 'ok' && r.provider === provider),
    unbilled = (r: (typeof rows)[number]) =>
      r.verdict === 'failed' &&
      r.detail === 'cap_reached' &&
      r.provider === null &&
      r.cost_micro === 0
  if (
    success.length === 1 &&
    rows.every((r) => r === success[0] || unbilled(r))
  )
    return agent.output.parse(success[0].output)
  if (rows.length > 0 && rows.length < 3 && rows.every(unbilled))
    return retryUnbilled()
  if (
    retryTruncated &&
    provider === 'anthropic' &&
    rows.length === 1 &&
    rows[0].verdict === 'failed' &&
    rows[0].provider === provider &&
    rows[0].model === claudeDesignModel &&
    rows[0].cost_micro > 0 &&
    rows[0].detail === 'incomplete:billing_usage'
  )
    return retryTruncated()
  return null
}
