import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database, Json } from '@/lib/supabase/database.types'

/**
 * `journey_reads` (FLOW-SPEED-001), and its commands, until the generated types are refreshed,
 * as `insights-db.ts` does for its table.
 */
type Row = {
  tenant_id: string
  name: string
  source: string
  value: Json | null
  read_at: string
  reading_since: string | null
}
type KeptReadsDatabase = Database & {
  public: {
    Tables: {
      journey_reads: {
        Row: Row
        Insert: never
        Update: Partial<Row>
        Relationships: []
      }
    }
    Functions: {
      keep_journey_read: {
        Args: {
          t: string
          read_name: string
          read_source: string
          read_value: Json
          is_whole: boolean
          begun: string
        }
        Returns: string
      }
      forget_journey_read: {
        Args: { t: string; read_name: string }
        Returns: undefined
      }
    }
  }
}

/** The same client, seen with the table of kept reads. */
export const keptReadsDb = (db: SupabaseClient<Database> | null) =>
  db as unknown as SupabaseClient<KeptReadsDatabase> | null
