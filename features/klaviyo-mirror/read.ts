import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import type { MessageStatus } from '@/lib/providers/klaviyo/history'
import { mirrorColumns, type MirrorCampaign } from './merge'
import { mirrorDb, partialScheduled, pullLeaseMs, type SyncRow } from './store'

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
  return (await tryMirrorCampaigns(db, tenantId, statuses)) ?? []
}

/** The same, but null when the mirror could not be read. */
async function tryMirrorCampaigns(
  db: SupabaseClient<Database>,
  tenantId: string,
  statuses: MessageStatus[]
): Promise<MirrorCampaign[] | null> {
  try {
    const { data, error } = await mirrorDb(db)
      .from('klaviyo_campaigns')
      .select(mirrorColumns)
      .eq('tenant_id', tenantId)
      .in('status', statuses)
      .order('send_at', { ascending: false, nullsFirst: true })
      .limit(600)
    if (error || !data) return null
    return data as unknown as MirrorCampaign[]
  } catch {
    return null
  }
}

/**
 * Whether the mirror lists every scheduled campaign as Klaviyo had them
 * after `readAt`: the last pull worked, read all of them, and began after
 * the history was read. Only then does a missing one mean it is gone.
 */
export function knowsScheduled(
  sync: Pick<SyncRow, 'pulled_at' | 'state' | 'reason'> | null,
  readAt: string
) {
  return (
    !!sync?.pulled_at &&
    sync.state === 'ready' &&
    !sync.reason?.includes(partialScheduled) &&
    Date.parse(sync.pulled_at) - pullLeaseMs > Date.parse(readAt)
  )
}

/** What the weekly history is merged with (see mergeMirror). */
export async function readHistoryMirror(
  db: SupabaseClient<Database>,
  tenantId: string,
  readAt: string
): Promise<{ rows: MirrorCampaign[]; allScheduled: boolean }> {
  // The sync first: rows read after it are at least as new.
  const sync = await readMirrorSync(db, tenantId)
  const rows = await tryMirrorCampaigns(db, tenantId, ['sent', 'scheduled'])
  return {
    rows: rows ?? [],
    allScheduled: rows !== null && knowsScheduled(sync, readAt)
  }
}

/** When the workspace's campaigns were last pulled (null: not yet). */
export async function readMirrorSync(
  db: SupabaseClient<Database>,
  tenantId: string
): Promise<Pick<
  SyncRow,
  'pulled_at' | 'results_at' | 'state' | 'reason'
> | null> {
  try {
    const { data, error } = await mirrorDb(db)
      .from('klaviyo_campaign_syncs')
      .select('pulled_at,results_at,state,reason')
      .eq('tenant_id', tenantId)
      .maybeSingle()
    return error ? null : data
  } catch {
    return null
  }
}
