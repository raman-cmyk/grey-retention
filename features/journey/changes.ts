import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { z } from 'zod'
import { untyped } from '@/features/popups/data'
import type { Database } from '@/lib/supabase/database.types'

/**
 * FLOW-107: what the owner asked to change in the emails of a flow, oldest
 * first. The owner's own Claude makes each change; GROS keeps the request
 * and the design from before it. FLOW-118: a change of time, or a message
 * taken out of the flow, GROS made itself. FLOW-120: so is one more message.
 */
const row = z.object({
  id: z.uuid(),
  campaign_id: z.uuid(),
  words: z.string(),
  state: z.enum(['open', 'done', 'undone']),
  before_version: z.int().nullable(),
  what: z.enum(['design', 'time', 'remove', 'add']).default('design'),
  message: z.string().nullish(),
  from_minutes: z.int().nullish(),
  to_minutes: z.int().nullish()
})
export type FlowChange = {
  id: string
  /** The email's design job. */
  job: string
  words: string
  state: 'open' | 'done' | 'undone'
  /** It is the newest one that still counts, and can be taken back. */
  undo: boolean
  /** Not about the words or look: when a message goes out (FLOW-118). */
  time?: {
    /** What the message was called then: "Email 2". */
    message: string
    /** Minutes after the start, before the change; null: it is new. */
    from: number | null
    /** And after it; null: the message was taken out of the flow. */
    to: number | null
  }
}

export function flowChangesOf(data: unknown): FlowChange[] {
  const rows = z.array(row).parse(data)
  // The design and the time of a message are taken back apart.
  const group = (r: z.infer<typeof row>) =>
    `${r.campaign_id}:${r.what === 'design' ? 'design' : 'time'}`
  const newest = new Map(
    rows.filter((r) => r.state !== 'undone').map((r) => [group(r), r.id])
  )
  return rows.map((r) => ({
    id: r.id,
    job: r.campaign_id,
    words: r.words,
    state: r.state,
    undo:
      newest.get(group(r)) === r.id &&
      (r.what !== 'design' || r.state === 'open' || r.before_version !== null),
    ...(r.what === 'design'
      ? {}
      : {
          time: {
            message: r.message ?? 'This message',
            from: r.what === 'add' ? null : (r.from_minutes ?? 0),
            to: r.to_minutes ?? null
          }
        })
  }))
}

/**
 * All changes of a flow, or those of one email its Claude makes; null when
 * they cannot be read.
 */
export async function readFlowChanges(
  db: SupabaseClient<Database>,
  tenantId: string,
  of: { flow: string } | { job: string }
): Promise<FlowChange[] | null> {
  const [column, id] =
    'flow' in of ? ['flow_id', of.flow] : ['campaign_id', of.job]
  const all = untyped(db)
    .from('journey_flow_changes')
    .select(
      'id,campaign_id,words,state,before_version,what,message,from_minutes,to_minutes'
    )
    .eq('tenant_id', tenantId)
    .eq(column!, id!)
  // "Send it after 2 days" is nothing for the one who writes the email.
  const read = await ('job' in of ? all.eq('what', 'design') : all)
    .order('seq', { ascending: true })
    .limit(500)
  if (read.error) return null
  try {
    return flowChangesOf(read.data)
  } catch {
    return null
  }
}
