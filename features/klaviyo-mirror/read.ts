import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import type { MessageStatus } from '@/lib/providers/klaviyo/history'
import { mirrorColumns, type MirrorCampaign } from './merge'
import { mirrorDb, type SyncRow } from './store'

/**
 * The workspace's mirrored Klaviyo campaigns of the given statuses, newest
 * send first (RLS: active members read their own workspace). Never throws:
 * a mirror that cannot be read is no campaigns, so the weekly history and
 * the calendar still show.
 */
export async function readMirrorCampaigns(
  db: SupabaseClient<Database>,
  tenantId: string,
  statuses: MessageStatus[]
): Promise<MirrorCampaign[]> {
  try {
    const { data, error } = await mirrorDb(db)
      .from('klaviyo_campaigns')
      .select(mirrorColumns)
      .eq('tenant_id', tenantId)
      .in('status', statuses)
      .order('send_at', { ascending: false, nullsFirst: true })
      .limit(600)
    if (error || !data) return []
    return data as unknown as MirrorCampaign[]
  } catch {
    return []
  }
}

/** When the workspace's campaigns were last pulled (null: not yet). */
export async function readMirrorSync(
  db: SupabaseClient<Database>,
  tenantId: string
): Promise<Pick<SyncRow, 'pulled_at' | 'results_at' | 'state'> | null> {
  try {
    const { data, error } = await mirrorDb(db)
      .from('klaviyo_campaign_syncs')
      .select('pulled_at,results_at,state')
      .eq('tenant_id', tenantId)
      .maybeSingle()
    return error ? null : data
  } catch {
    return null
  }
}
