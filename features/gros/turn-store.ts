import 'server-only'
import { z } from 'zod'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database, Json } from '@/lib/supabase/database.types'
import type { ChatCheckpoint } from './agent-contract'

/** Exact additive RPC contracts until schema tooling regenerates Database. */
type Rpc = (
  name:
    | 'begin_gros_turn'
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
  checkpoint: z.unknown(),
  history: z.array(z.object({ role: z.string(), body: z.string() })).max(12)
})
export type ClaimedTurn = z.infer<typeof claimedTurnSchema>
export const turnStatusSchema = z.object({
  id: z.uuid(),
  chat: z.uuid(),
  status: z.enum(['queued', 'running', 'succeeded', 'failed']),
  progress: z.string(),
  body: z.string().nullable(),
  canResume: z.boolean()
})
export async function saveTurn(
  db: SupabaseClient<Database>,
  turn: ClaimedTurn,
  checkpoint: ChatCheckpoint,
  progress: string,
  options: { answer?: string; failed?: boolean; release?: boolean } = {}
) {
  const r = await turnRpc(db)('save_gros_turn', {
    turn: turn.id,
    lease: turn.lease,
    checkpoint: checkpoint as unknown as Json,
    progress,
    answer: options.answer,
    failed: options.failed ?? false,
    release: options.release ?? false
  })
  if (r.error) throw new Error('assistant_checkpoint_unavailable')
}
