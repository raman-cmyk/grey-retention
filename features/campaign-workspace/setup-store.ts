import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database, Json } from '@/lib/supabase/database.types'
import { setupRowSchema, type SetupRow } from './setup-contract'
export type SetupDb = SupabaseClient<Database>
type SetupDatabase = {
  public: {
    Tables: {
      campaign_setups: {
        Row: SetupRow & {
          tenant_id: string
          actor_id: string
          request_key: string
        }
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
export const setupTable = (db: SetupDb) =>
  (db as unknown as SupabaseClient<SetupDatabase>).from('campaign_setups')
export const setupRpc = (db: SetupDb) =>
  db.rpc.bind(db) as unknown as (
    name:
      | 'save_campaign_setup'
      | 'archive_campaign_setup'
      | 'submit_client_design_setup',
    args: Record<string, Json | undefined>
  ) => PromiseLike<{ data: Json | null; error: { code?: string } | null }>
export async function ownSetup(
  db: SetupDb,
  tenant: string,
  actor: string,
  id: string
) {
  const r = await setupTable(db)
    .select('*')
    .eq('tenant_id', tenant)
    .eq('actor_id', actor)
    .eq('id', id)
    .maybeSingle()
  if (r.error || !r.data)
    throw new Error('This setup is unavailable in your workspace.')
  return setupRowSchema.parse(r.data)
}
