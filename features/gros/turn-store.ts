import 'server-only'
import { z } from 'zod'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database, Json } from '@/lib/supabase/database.types'
import {
  checkpointSchema,
  type ChatCheckpoint,
  type ToolObservation
} from './agent-contract'

/** Exact additive RPC contracts until schema tooling regenerates Database. */
type Rpc = (
  name:
    | 'begin_gros_turn'
    | 'begin_gros_turn_with_files'
    | 'gros_turn_status'
    | 'claim_gros_turn'
    | 'save_gros_turn',
  args: Record<string, Json | undefined>
) => PromiseLike<{ data: Json | null; error: { code?: string } | null }>
export const turnRpc = (db: SupabaseClient<Database>) =>
  db.rpc.bind(db) as unknown as Rpc
export const claimedTurnSchema = z.object({
  id: z.uuid(),
  tenant: z.uuid(),
  actor: z.uuid(),
  chat: z.uuid(),
  campaign: z.uuid().nullable(),
  question: z.string(),
  lease: z.uuid(),
  hasFiles: z.boolean().optional(),
  checkpoint: z.unknown(),
  history: z.array(z.object({ role: z.string(), body: z.string() })).max(12)
})
export type ClaimedTurn = z.infer<typeof claimedTurnSchema>
type EvidenceDatabase = Database & {
  public: {
    Tables: {
      gros_turns: {
        Row: {
          id: string
          tenant_id: string
          conversation_id: string
          checkpoint: Json
          status: string
          created_at: string
        }
        Insert: never
        Update: never
        Relationships: []
      }
    }
  }
}
export type PriorEvidence = { checkedAt: string; observation: ToolObservation }
/** Follow-ups need the actual evidence, not only the previous prose summary.
 * Always scope service-role reads to the claimed tenant and conversation. */
export async function priorGrosEvidence(
  db: SupabaseClient<Database>,
  turn: ClaimedTurn
): Promise<PriorEvidence[]> {
  const r = await (db as unknown as SupabaseClient<EvidenceDatabase>)
    .from('gros_turns')
    .select('checkpoint,created_at')
    .eq('tenant_id', turn.tenant)
    .eq('conversation_id', turn.chat)
    .neq('id', turn.id)
    .eq('status', 'succeeded')
    .order('created_at', { ascending: false })
    .limit(3)
  if (r.error) return []
  const evidence: PriorEvidence[] = []
  const seen = new Set<string>()
  let size = 0
  for (const row of r.data ?? []) {
    const parsed = checkpointSchema.safeParse(row.checkpoint)
    if (!parsed.success) continue
    for (const observation of parsed.data.observations.toReversed()) {
      const identity = JSON.stringify(observation.tool)
      if (seen.has(identity)) continue
      seen.add(identity)
      const item = { checkedAt: row.created_at, observation }
      const bytes = JSON.stringify(item).length
      if (size + bytes > 16000 || evidence.length >= 6) continue
      evidence.push(item)
      size += bytes
    }
  }
  return evidence
}
export const turnStatusSchema = z.object({
  id: z.uuid(),
  chat: z.uuid(),
  status: z.enum(['queued', 'running', 'succeeded', 'failed']),
  progress: z.string(),
  body: z.string().nullable(),
  canResume: z.boolean()
})

/** Text cut inside an emoji is refused by the database: the whole save would
 * fail. Half a character becomes a replacement mark. */
const wellFormed = <T>(value: T): T =>
  JSON.parse(
    JSON.stringify(value, (_, v) =>
      typeof v === 'string' ? v.toWellFormed() : v
    )
  )

/**
 * GROS-SMART-001: reads that hold private work of the person who asked, from
 * outside this chat. Everyone who can see a chat can read its saved turns, and
 * a private chat can be shared later, so these results are never saved. A turn
 * that continues in another run reads them again first, before it asks the
 * model: a slow model would else ask for them in every run and never answer.
 * A follow-up reads them again too.
 */
const neverSaved = new Set<ToolObservation['tool']['name']>([
  'calendar',
  'earlier_chats'
])
export async function saveTurn(
  db: SupabaseClient<Database>,
  turn: ClaimedTurn,
  checkpoint: ChatCheckpoint,
  progress: string,
  options: { answer?: string; failed?: boolean; release?: boolean } = {}
) {
  const left = checkpoint.observations.filter((o) =>
    neverSaved.has(o.tool.name)
  )
  const done = options.answer !== undefined || options.failed
  const r = await turnRpc(db)('save_gros_turn', {
    turn: turn.id,
    lease: turn.lease,
    checkpoint: wellFormed({
      ...checkpoint,
      observations: checkpoint.observations.filter((o) => !left.includes(o)),
      ...(done || !left.length
        ? {}
        : {
            pendingTools: [
              ...left.map((o) => o.tool),
              ...checkpoint.pendingTools
            ].slice(0, 3)
          })
    }) as unknown as Json,
    progress,
    answer: options.answer,
    failed: options.failed ?? false,
    release: options.release ?? false
  })
  if (r.error) throw new Error('assistant_checkpoint_unavailable')
}
