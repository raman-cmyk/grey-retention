import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database, Json } from '@/lib/supabase/database.types'

export type AutopilotDb = SupabaseClient<Database>
type Row = { Row: Record<string, unknown>; Insert: never; Update: never }
/** The generated types do not know the newest tables and commands yet. */
type Tables = {
  public: {
    Tables: {
      autopilot_runs: Row & { Relationships: [] }
      autopilot_items: Row & { Relationships: [] }
    }
    Views: Record<string, never>
    Functions: Record<string, never>
    Enums: Record<string, never>
    CompositeTypes: Record<string, never>
  }
}
export const autopilotTable = (
  db: AutopilotDb,
  table: 'autopilot_runs' | 'autopilot_items'
) => (db as unknown as SupabaseClient<Tables>).from(table)

export const autopilotRpc = (db: AutopilotDb) =>
  db.rpc.bind(db) as unknown as (
    name:
      | 'answer_autopilot_draft'
      | 'autopilot_draft_versions'
      | 'finish_autopilot_review'
      | 'stop_autopilot_item'
      | 'claim_autopilot_run'
      | 'save_autopilot_run'
      | 'plan_autopilot_items'
      | 'start_autopilot_item'
      | 'settle_autopilot_item'
      | 'remake_autopilot_emails'
      | 'adjust_autopilot_plan'
      | 'nudge_autopilot'
      | 'autopilot_ready_cards',
    args: Record<string, Json | undefined>
  ) => PromiseLike<{
    data: Json | null
    error: { code?: string; details?: string | null } | null
  }>

/**
 * AUTO-RELOOK-001: the owner changed a campaign by hand, so Autopilot looks
 * again soon. Never in the way of his change: the next visit sees it anyway.
 */
export async function autopilotLooksAgain(db: AutopilotDb, tenant: string) {
  try {
    await autopilotRpc(db)('nudge_autopilot', { t: tenant })
  } catch {
    /* The scheduled visit finds the change. */
  }
}
