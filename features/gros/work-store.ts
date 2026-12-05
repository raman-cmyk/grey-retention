import 'server-only'
import { z } from 'zod'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database, Json } from '@/lib/supabase/database.types'
import {
  checkedWork,
  workProposalSchema,
  workRefSchema,
  type WorkProposal
} from './work-contract'
import type { ClaimedTurn } from './turn-store'

type RpcName =
  | 'save_gros_work_proposal'
  | 'edit_gros_work'
  | 'confirm_gros_work'
  | 'claim_gros_work'
  | 'save_gros_work_progress'
  | 'gros_work_status'
  | 'gros_work_list'
  | 'gros_work_version'
  | 'gros_work_for_turn'
export const workRpc = (db: SupabaseClient<Database>) =>
  db.rpc.bind(db) as unknown as (
    name: RpcName,
    args: Record<string, Json | undefined>
  ) => PromiseLike<{
    data: Json | null
    error: { code?: string; message?: string } | null
  }>
export const workResultSchema = z.object({
  step: z.number().int().nonnegative(),
  tool: z.string(),
  id: z.string(),
  verified: z.boolean(),
  note: z.string().max(500)
})
export const workCheckpointSchema = z.object({
  next: z.number().int().min(0).max(8).default(0),
  inFlight: z.boolean().default(false),
  results: z.array(workResultSchema).max(8).default([])
})
export const workRecordSchema = z.object({
  id: z.uuid(),
  chat: z.uuid(),
  revision: z.number().int().positive(),
  proposal: workProposalSchema,
  status: z.enum([
    'draft',
    'queued',
    'running',
    'succeeded',
    'blocked',
    'unknown'
  ]),
  progress: z.string(),
  updatedAt: z.string(),
  results: z.array(workResultSchema),
  canResume: z.boolean(),
  versions: z.array(
    z.object({ revision: z.number().int(), createdAt: z.string() })
  )
})
export type WorkRecord = z.infer<typeof workRecordSchema>
export async function persistWorkProposal(
  db: SupabaseClient<Database>,
  turn: ClaimedTurn,
  input: WorkProposal
) {
  const proposal = checkedWork(input)
  const r = await workRpc(db)('save_gros_work_proposal', {
    turn: turn.id,
    lease: turn.lease,
    proposal: proposal as unknown as Json
  })
  if (r.error) throw new Error('saved_work_unavailable')
  return workRefSchema.parse(r.data)
}
