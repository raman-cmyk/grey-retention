import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database, Json } from '@/lib/supabase/database.types'

/**
 * `customer_insights` and its three commands (AUD-INSIGHTS-001), until the
 * generated types are refreshed (`pnpm supabase:types` after the migration
 * is applied), as BDI-003 does for its table.
 */
export type InsightsDatabase = Database & {
  public: {
    Tables: {
      customer_insights: {
        Row: {
          tenant_id: string
          insights: Json | null
          read_at: string | null
          reading_since: string | null
          failure: string | null
          failed_at: string | null
          updated_at: string
        }
        Insert: never
        Update: never
        Relationships: []
      }
    }
    Functions: {
      claim_customer_insights_read: {
        Args: { t: string }
        Returns: string | null
      }
      record_customer_insights: {
        Args: { t: string; token: string; insights: Json }
        Returns: undefined
      }
      fail_customer_insights_read: {
        Args: { t: string; token: string; reason: string }
        Returns: undefined
      }
    }
  }
}

export type InsightsDb = SupabaseClient<InsightsDatabase>

/** The same client, seen with the insights table and commands. */
export const insightsDb = (db: SupabaseClient<Database>) =>
  db as unknown as InsightsDb
