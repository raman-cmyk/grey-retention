import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import { autopilotFrom, type Autopilot } from './rules'

/** Reached through a narrow signature until the next `pnpm supabase:types`. */
type Untyped = {
  from(table: 'campaign_autopilot'): {
    select(columns: string): {
      eq(
        column: 'tenant_id',
        value: string
      ): {
        maybeSingle(): PromiseLike<{ data: unknown; error: unknown }>
      }
    }
  }
}

const columns =
  'enabled,paused_at,sends_per_week,blackout_weekdays,blackout_dates,revision'

/**
 * The workspace's autopilot (AUD-AUTO-001), with the caller's client: a
 * member reads their own workspace through RLS; the worker passes a
 * service-role client. Null when it cannot be read.
 */
export async function readAutopilot(
  db: SupabaseClient<Database>,
  tenantId: string
): Promise<Autopilot | null> {
  const { data, error } = await (db as unknown as Untyped)
    .from('campaign_autopilot')
    .select(columns)
    .eq('tenant_id', tenantId)
    .maybeSingle()
  if (error) return null
  return autopilotFrom(data)
}
