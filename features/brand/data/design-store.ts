import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import { designFrom, type DesignView } from './design'

/**
 * BDI-003: the read of the owner's design preferences
 * (`brand_design_preferences`), readable by the workspace's active
 * members; the caller passes the member's own client (the page) or the
 * worker's (the store, after it checked the workspace). No row gives the
 * defaults, unsaved. A failed read throws.
 */

type Db = SupabaseClient<Database>

/**
 * The table until the generated types are refreshed (`pnpm
 * supabase:types` after the migration is applied); reads only.
 */
type DesignDatabase = Database & {
  public: {
    Tables: {
      brand_design_preferences: {
        Row: {
          tenant_id: string
          style: string
          photos: string
          text_emails: string
          revision: number
          updated_by: string | null
          updated_at: string
        }
        Insert: never
        Update: never
        Relationships: []
      }
    }
  }
}

export async function readDesignPreferences(
  db: Db,
  tenantId: string
): Promise<DesignView> {
  const { data, error } = await (
    db as unknown as SupabaseClient<DesignDatabase>
  )
    .from('brand_design_preferences')
    .select('style,photos,text_emails,revision')
    .eq('tenant_id', tenantId)
    .maybeSingle()
  if (error) throw error
  return {
    prefs: designFrom(data ?? {}),
    saved: !!data,
    revision:
      data && Number.isInteger(data.revision) && data.revision > 0
        ? data.revision
        : 0
  }
}
