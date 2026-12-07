import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import {
  guidelineLimits,
  guidelinesReading,
  type GuidelinesReadRow,
  type GuidelinesView
} from './guidelines'

/**
 * BDI-004: the read of the brand guidelines files
 * (`brand_guideline_files`), readable by the workspace's active members;
 * the caller passes the member's own client. A failed read throws.
 */

type Db = SupabaseClient<Database>

/**
 * The table until the generated types are refreshed (`pnpm
 * supabase:types` after the migration is applied); reads only.
 */
type GuidelinesDatabase = Database & {
  public: {
    Tables: {
      brand_guideline_files: {
        Row: {
          id: string
          tenant_id: string
          name: string
          path: string
          sha256: string
          bytes: number
          pages: number
          created_by: string | null
          created_at: string
        }
        Insert: never
        Update: never
        Relationships: []
      }
    }
  }
}

export async function readGuidelineFiles(
  db: Db,
  tenantId: string
): Promise<GuidelinesView> {
  const { data, error } = await (
    db as unknown as SupabaseClient<GuidelinesDatabase>
  )
    .from('brand_guideline_files')
    .select('id,name,pages,bytes,created_at')
    .eq('tenant_id', tenantId)
    .order('created_at', { ascending: false })
    .limit(guidelineLimits.files)
  if (error) throw error
  // BDI-004b: the newest read. Unreadable: the files still show.
  const read = await db
    .from('job_runs')
    .select('status,updated_at,checkpoint')
    .eq('tenant_id', tenantId)
    .eq('kind', 'brand.read_guidelines')
    .order('created_at', { ascending: false })
    .limit(1)
  const row = read.error
    ? null
    : ((read.data?.[0] as GuidelinesReadRow | undefined) ?? null)
  return {
    reading: data?.length ? guidelinesReading(row) : null,
    files: (data ?? []).map((f) => ({
      id: f.id,
      name: f.name,
      pages: f.pages,
      bytes: f.bytes,
      addedAt: f.created_at
    }))
  }
}
