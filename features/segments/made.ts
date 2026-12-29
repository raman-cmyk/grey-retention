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
          channel: 'email' | 'sms'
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
          p_channel: 'email' | 'sms'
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
 * The history's audiences, with the segments the owner described in GROS
 * marked, and those made since it was read added (SEG-DESCRIBE-001). An
 * older one is left to the history itself: when it is not in there, it is
 * gone from Klaviyo. A store with more segments than the history keeps shows
 * all of them: every send looks the segment up in Klaviyo again.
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
      .select('segment_id,name,channel,created_at')
      .eq('tenant_id', tenantId)
      .order('created_at', { ascending: false })
      .limit(500)
    if (!data?.length) return history
    const made = new Map(data.map((s) => [s.segment_id, s]))
    const known = new Set(history.audiences.map((a) => a.id))
    const since =
      history.audiences.length < maxSavedAudiences
        ? Date.parse(readAt) - readTakesMs
        : 0
    return {
      ...history,
      audiences: [
        ...history.audiences.map((a) => {
          const own = made.get(a.id)
          return own ? { ...a, made: own.channel } : a
        }),
        ...data
          .filter(
            (s) => !known.has(s.segment_id) && Date.parse(s.created_at) > since
          )
          .map((s) => ({
            id: s.segment_id,
            kind: 'segment' as const,
            name: s.name,
            active: true,
            starred: false,
            excludedOnly: false,
            made: s.channel
          }))
      ]
    }
  } catch {
    return history
  }
}
