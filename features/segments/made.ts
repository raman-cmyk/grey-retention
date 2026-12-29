import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database, Json } from '@/lib/supabase/database.types'
import {
  maxSavedAudiences,
  type HistorySnapshot
} from '@/features/onboarding/history/facts'

type MadeDatabase = {
  public: {
    Tables: {
      described_segments: {
        Row: {
          tenant_id: string
          segment_id: string
          name: string
          created_at: string
        }
        Insert: never
        Update: never
        Relationships: []
      }
    }
    Views: Record<string, never>
    Functions: {
      save_described_segment: {
        Args: {
          t: string
          actor: string
          p_segment: string
          p_name: string
          p_description: string
          p_definition: Json
        }
        Returns: undefined
      }
    }
    Enums: Record<string, never>
    CompositeTypes: Record<string, never>
  }
}
export const madeDb = (db: SupabaseClient<Database>) =>
  db as unknown as SupabaseClient<MadeDatabase>

/** A history read may have started this long before it was saved. */
const readTakesMs = 3_600_000

/**
 * The history's audiences with the segments the owner made in GROS since it
 * was read (SEG-DESCRIBE-001). An older one is left to the history itself:
 * when it is not in there, it is gone from Klaviyo. A store with more
 * segments than the history keeps shows all of them: every send looks the
 * segment up in Klaviyo again.
 */
export async function withMadeSegments(
  db: SupabaseClient<Database>,
  tenantId: string,
  history: HistorySnapshot,
  readAt: string
): Promise<HistorySnapshot> {
  try {
    const { data } = await madeDb(db)
      .from('described_segments')
      .select('segment_id,name')
      .eq('tenant_id', tenantId)
      .gt(
        'created_at',
        history.audiences.length < maxSavedAudiences
          ? new Date(Date.parse(readAt) - readTakesMs).toISOString()
          : new Date(0).toISOString()
      )
      .order('created_at', { ascending: false })
      .limit(50)
    const known = new Set(history.audiences.map((a) => a.id))
    const made = (data ?? []).filter((s) => !known.has(s.segment_id))
    if (!made.length) return history
    return {
      ...history,
      audiences: [
        ...history.audiences,
        ...made.map((s) => ({
          id: s.segment_id,
          kind: 'segment' as const,
          name: s.name,
          active: true,
          starred: false,
          excludedOnly: false
        }))
      ]
    }
  } catch {
    return history
  }
}
