import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import type { MonthIdea, WinnerParts } from './contract'

/**
 * WIN-IDEAS-001 tables (migration winning_ideas), typed here like the
 * campaign mirror until the generated types are refreshed.
 */
export type WinnerRow = {
  tenant_id: string
  message_id: string
  parts: WinnerParts | null
  audience: string[] | null
  tries: number
  read_at: string
}
export type IdeasRow = {
  tenant_id: string
  month: string
  made_from: string | null
  ideas: { id: string; idea: MonthIdea | null }[]
  made_at: string | null
  lease_until: string | null
}
type IdeasDatabase = {
  public: {
    Tables: {
      winning_emails: {
        Row: WinnerRow
        Insert: WinnerRow
        Update: Partial<WinnerRow>
        Relationships: []
      }
      winning_ideas: {
        Row: IdeasRow
        Insert: Partial<IdeasRow> & Pick<IdeasRow, 'tenant_id' | 'month'>
        Update: Partial<IdeasRow>
        Relationships: []
      }
      /** ANGLE-009: the words on an email's pictures, when they were read. */
      klaviyo_campaigns: {
        Row: {
          tenant_id: string
          message_id: string
          picture_words: string | null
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
export type IdeasDb = SupabaseClient<IdeasDatabase>
export const ideasDb = (db: SupabaseClient<Database>) =>
  db as unknown as IdeasDb

export async function winnerRows(
  db: SupabaseClient<Database>,
  tenantId: string,
  ids: readonly string[]
) {
  if (!ids.length) return new Map<string, WinnerRow>()
  const { data, error } = await ideasDb(db)
    .from('winning_emails')
    .select('*')
    .eq('tenant_id', tenantId)
    .in('message_id', [...ids])
  if (error) throw error
  return new Map(data.map((row) => [row.message_id, row]))
}

export async function ideasRow(
  db: SupabaseClient<Database>,
  tenantId: string,
  month: string
) {
  const { data, error } = await ideasDb(db)
    .from('winning_ideas')
    .select('*')
    .eq('tenant_id', tenantId)
    .eq('month', month)
    .maybeSingle()
  if (error) throw error
  return data
}
