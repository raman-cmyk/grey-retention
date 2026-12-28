import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { z } from 'zod'
import { untyped } from '@/features/popups/data'
import type { Database } from '@/lib/supabase/database.types'

/**
 * FLOW-107: what the owner asked to change in the emails of a flow, oldest
 * first. The owner's own Claude makes each change; GROS keeps the request
 * and the design from before it.
 */
const row = z.object({
  id: z.uuid(),
  campaign_id: z.uuid(),
  words: z.string(),
  state: z.enum(['open', 'done', 'undone']),
  before_version: z.int().nullable()
})
export type FlowChange = {
  id: string
  /** The email's design job. */
  job: string
  words: string
  state: 'open' | 'done' | 'undone'
  /** It is the newest one that still counts, and can be taken back. */
  undo: boolean
}

export function flowChangesOf(data: unknown): FlowChange[] {
  const rows = z.array(row).parse(data)
  const newest = new Map(
    rows.filter((r) => r.state !== 'undone').map((r) => [r.campaign_id, r.id])
  )
  return rows.map((r) => ({
    id: r.id,
    job: r.campaign_id,
    words: r.words,
    state: r.state,
    undo:
      newest.get(r.campaign_id) === r.id &&
      (r.state === 'open' || r.before_version !== null)
  }))
}

/** All changes of a flow, or of one email; null when they cannot be read. */
export async function readFlowChanges(
  db: SupabaseClient<Database>,
  tenantId: string,
  of: { flow: string } | { job: string }
): Promise<FlowChange[] | null> {
  const [column, id] =
    'flow' in of ? ['flow_id', of.flow] : ['campaign_id', of.job]
  const read = await untyped(db)
    .from('journey_flow_changes')
    .select('id,campaign_id,words,state,before_version')
    .eq('tenant_id', tenantId)
    .eq(column!, id!)
    .order('seq', { ascending: true })
    .limit(500)
  if (read.error) return null
  try {
    return flowChangesOf(read.data)
  } catch {
    return null
  }
}
