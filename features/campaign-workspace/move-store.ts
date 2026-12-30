import 'server-only'
import { z } from 'zod'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database, Json } from '@/lib/supabase/database.types'

export const campaignMoveSchema = z.object({
  id: z.uuid(),
  tenant_id: z.uuid(),
  actor_id: z.uuid(),
  card_id: z.string(),
  kind: z.enum(['plan', 'build', 'reference', 'provider']),
  state: z.enum([
    'placed',
    'reverting',
    'scheduling',
    'moved',
    'stopped',
    'unknown'
  ]),
  day: z.string(),
  to_at: z.string().nullable(),
  from_at: z.string().nullable(),
  campaign_id: z.string().nullable(),
  message_id: z.string().nullable(),
  started: z.boolean(),
  checks: z.number().int(),
  error: z.string().nullable(),
  lease_token: z.uuid().nullable(),
  available_at: z.string(),
  updated_at: z.string()
})
export type CampaignMove = z.infer<typeof campaignMoveSchema>
export type MoveDb = SupabaseClient<Database>
type DB = {
  public: {
    Tables: {
      campaign_moves: {
        Row: CampaignMove
        Insert: never
        Update: never
        Relationships: []
      }
    }
    Views: Record<string, never>
    Functions: Record<string, never>
    Enums: Record<string, never>
    CompositeTypes: Record<string, never>
  }
}
export const moveTable = (db: MoveDb) =>
  (db as unknown as SupabaseClient<DB>).from('campaign_moves')
export const moveRpc = (db: MoveDb) =>
  db.rpc.bind(db) as unknown as (
    name:
      | 'place_campaign'
      | 'begin_campaign_move'
      | 'claim_campaign_move'
      | 'save_campaign_move',
    args: Record<string, Json | undefined>
  ) => PromiseLike<{ data: Json | null; error: { code?: string } | null }>

/** When a written email goes out, if the owner moved it before scheduling. */
export async function placedAt(
  db: MoveDb,
  tenant: string,
  actor: string,
  build: string
) {
  const r = await moveTable(db)
    .select('to_at')
    .eq('tenant_id', tenant)
    .eq('actor_id', actor)
    .eq('card_id', build)
    .eq('state', 'placed')
    .maybeSingle()
  if (r.error) throw new Error('The day of this campaign could not be read.')
  return r.data?.to_at ?? null
}
export const moveActive = (state: CampaignMove['state']) =>
  state === 'reverting' || state === 'scheduling'
