import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import type { MirrorRow, SyncRow } from '@/features/klaviyo-mirror/store'
import type { AngleRow } from './view'

/**
 * ANGLE-001 tables and commands (migration 20261229100000), typed here like
 * the campaign mirror until the generated types are refreshed.
 */
export type SentRow = MirrorRow & {
  angle_id: string | null
  angle_offer: string | null
  angle_holiday: string | null
  angle_read_at: string | null
  angle_tries: number
  /** ANGLE-009: the words on its pictures, and when they were looked at. */
  picture_words: string | null
  pictures_read_at: string | null
  picture_tries: number
}
export type AngleSyncRow = SyncRow & {
  angles_lease_until: string | null
  angles_tried_at: string | null
  angles_reason: string | null
}
type AngleDatabase = {
  public: {
    Tables: {
      brand_angles: {
        Row: AngleRow & {
          tenant_id: string
          /** The reason as it was first found, before any edit. */
          found_key: string
          found_in: 'emails' | 'ads' | 'owner'
          decided_at: string | null
          created_at: string
        }
        Insert: never
        Update: never
        Relationships: []
      }
      /** ANGLE-002: the angle of each email GROS prepared. */
      brand_angle_uses: {
        Row: {
          tenant_id: string
          use_key: string
          angle_id: string | null
          send_at: string | null
          seq: number
        }
        Insert: never
        Update: never
        Relationships: []
      }
      klaviyo_campaigns: {
        Row: SentRow
        Insert: never
        Update: Partial<
          Pick<SentRow, 'picture_words' | 'pictures_read_at' | 'picture_tries'>
        >
        Relationships: []
      }
      klaviyo_campaign_syncs: {
        Row: AngleSyncRow
        Insert: { tenant_id: string }
        Update: Partial<
          Pick<
            AngleSyncRow,
            'angles_lease_until' | 'angles_tried_at' | 'angles_reason'
          >
        >
        Relationships: []
      }
    }
    Views: Record<string, never>
    Functions: {
      record_email_angles: {
        Args: { t: string; emails: unknown }
        Returns: number
      }
      use_brand_angle: {
        Args: {
          t: string
          p_key: string
          p_angle: string | null
          p_send_at: string | null
          expected: number
        }
        Returns: number
      }
      miss_email_angles: {
        Args: { t: string; message_ids: string[] }
        Returns: number
      }
      record_ad_angles: {
        Args: {
          t: string
          source: string
          currency: string | null
          read_from: string | null
          read_to: string | null
          angles: unknown
        }
        Returns: number
      }
      decide_brand_angle: {
        Args: {
          angle: string
          expected_revision: number
          decision: 'approve' | 'reject' | 'edit'
          new_words?: string
          new_niche?: string
          new_kind?: string
        }
        Returns: number
      }
      add_own_angle: {
        Args: {
          t: string
          own_words: string
          own_niche: string | null
          own_kind: string | null
        }
        Returns: string
      }
    }
    Enums: Record<string, never>
    CompositeTypes: Record<string, never>
  }
}
export type AngleDb = SupabaseClient<AngleDatabase>
export const angleDb = (db: SupabaseClient<Database>) =>
  db as unknown as AngleDb

export const angleColumns =
  'id,words,kind,niche,state,revision,found_in,ad_source,ad_count,ad_spend,ad_purchases,ad_purchase_value,ad_roas,ad_currency' as const
