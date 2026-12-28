import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { readPages } from '@/lib/db/read-pages'
import type { Database } from '@/lib/supabase/database.types'
import { angleColumns, angleDb } from './store'
import { rankedAngles, type AngleRow, type EmailTag } from './view'

/** Every stored angle, the best first, with its proof from stored numbers. */
export async function readAngles(
  db: SupabaseClient<Database>,
  tenantId: string
) {
  const m = angleDb(db)
  const [rows, tags, connection] = await Promise.all([
    m
      .from('brand_angles')
      .select(angleColumns)
      .eq('tenant_id', tenantId)
      .order('created_at')
      .limit(200),
    readPages((from, to) =>
      m
        .from('klaviyo_campaigns')
        .select('angle_id,angle_offer,results')
        .eq('tenant_id', tenantId)
        .eq('status', 'sent')
        .not('angle_id', 'is', null)
        // ANGLE-005: an email that is to be read again proves nothing yet.
        .not('angle_read_at', 'is', null)
        .order('message_id')
        .range(from, to)
    ),
    db
      .from('workspace_connections')
      .select('mode,status,account_currency')
      .eq('tenant_id', tenantId)
      .eq('provider', 'klaviyo')
      .maybeSingle()
  ])
  const error = rows.error ?? tags.error ?? connection.error
  if (error) throw error
  return {
    connection: connection.data,
    refused: (rows.data ?? [])
      .filter((a) => a.state === 'rejected')
      .map((a) => a.words),
    angles: rankedAngles(
      rows.data as AngleRow[],
      (tags.data ?? []) as EmailTag[],
      connection.data?.account_currency ?? null
    )
  }
}
