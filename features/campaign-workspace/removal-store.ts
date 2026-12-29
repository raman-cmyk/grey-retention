import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'

/** In `error` of a removed row: Klaviyo no longer had it; not read yet. */
export const deletedInKlaviyo = 'deleted_in_klaviyo'

export type RemovalDb = SupabaseClient<Database>
export type RemovalRow = {
  tenant_id: string
  card_id: string
  actor_id: string
  kind: 'local' | 'reference' | 'build' | 'campaign' | 'provider'
  state: 'pending' | 'removed' | 'blocked'
  provider_campaign_id: string | null
  message_id: string | null
  started: boolean
  cancelled_schedule: boolean
  error: string | null
}
type RemovalDatabase = {
  public: {
    Tables: {
      campaign_list_removals: {
        Row: RemovalRow
        Insert: never
        Update: Partial<RemovalRow>
        Relationships: []
      }
    }
    Views: Record<string, never>
    Functions: {
      remove_campaign_list_item: {
        Args: {
          t: string
          card: string
          source_kind: RemovalRow['kind']
          provider?: string
          message?: string
        }
        Returns: RemovalRow['state']
      }
      settle_klaviyo_removal: {
        Args: {
          p_tenant: string
          p_card: string
          p_kind: 'reference' | 'build' | 'provider'
          p_campaign: string
          p_gone: boolean
        }
        Returns: boolean
      }
    }
    Enums: Record<string, never>
    CompositeTypes: Record<string, never>
  }
}
export const removalDb = (db: RemovalDb) =>
  db as unknown as SupabaseClient<RemovalDatabase>
