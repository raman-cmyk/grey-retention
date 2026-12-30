import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import type { MessageStatus } from '@/lib/providers/klaviyo/history'

/**
 * KLV-MIRROR tables (migration 20261220153000). Typed here, like the
 * campaign list removals, until the generated types are refreshed.
 */

/** A pull holds its workspace this long at most (two never overlap). */
export const pullLeaseMs = 90_000

/** The sync's reason when the scheduled campaigns were not all read. */
export const partialScheduled = 'scheduled:partial'

export type MirrorRow = {
  tenant_id: string
  message_id: string
  campaign_id: string | null
  status: MessageStatus
  name: string | null
  campaign_name: string | null
  subject: string | null
  preview: string | null
  channel: string | null
  strategy: 'static' | 'local' | 'optimized'
  archived: boolean
  ab_test: boolean
  content_known: boolean
  send_at: string | null
  created_in_klaviyo: string | null
  /** Klaviyo's report statistics for this message (rates as fractions). */
  results: Record<string, number> | null
  results_at: string | null
  seen_at: string
}

export type SyncRow = {
  tenant_id: string
  pulled_at: string | null
  full_at: string | null
  results_at: string | null
  lease_until: string | null
  report_day: string | null
  report_calls: number
  placed_order_metric: string | null
  state: 'ready' | 'paused' | 'failed'
  reason: string | null
  updated_at: string
}

/** CAMP-LOOK-001 (migration 20261231235700): plain text or a design. */
export type LookRow = {
  tenant_id: string
  message_id: string
  look: 'text' | 'design' | null
  tries: number
  checked_at: string
}

type MirrorDatabase = {
  public: {
    Tables: {
      klaviyo_campaigns: {
        Row: MirrorRow
        Insert: Omit<MirrorRow, 'results' | 'results_at'> &
          Partial<Pick<MirrorRow, 'results' | 'results_at'>>
        Update: Partial<MirrorRow>
        Relationships: []
      }
      klaviyo_email_looks: {
        Row: LookRow
        Insert: LookRow
        Update: Partial<LookRow>
        Relationships: []
      }
      klaviyo_campaign_syncs: {
        Row: SyncRow
        Insert: Partial<SyncRow> & { tenant_id: string }
        Update: Partial<SyncRow>
        Relationships: []
      }
    }
    Views: Record<string, never>
    Functions: Record<string, never>
    Enums: Record<string, never>
    CompositeTypes: Record<string, never>
  }
}

export type MirrorDb = SupabaseClient<MirrorDatabase>
export const mirrorDb = (db: SupabaseClient<Database>) =>
  db as unknown as MirrorDb
