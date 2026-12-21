import 'server-only'
import { z } from 'zod'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database, Json } from '@/lib/supabase/database.types'
export const deliveryJobSchema = z.object({
  id: z.uuid(),
  tenant_id: z.uuid(),
  actor_id: z.uuid(),
  build_id: z.uuid(),
  revision: z.number().int().positive(),
  intent: z.enum(['schedule', 'pullback']),
  state: z.enum([
    'queued',
    'checking',
    'scheduled',
    'ready',
    'blocked',
    'unknown'
  ]),
  send_at: z.string(),
  timezone: z.string(),
  campaign_id: z.string(),
  message_id: z.string(),
  snapshot_email: z.unknown(),
  snapshot_push: z.record(z.string(), z.unknown()),
  automation_hold: z.boolean(),
  mode_revision: z.number().int().nullable(),
  started: z.boolean(),
  checks: z.number().int(),
  progress: z.string(),
  error: z.string().nullable(),
  lease_token: z.uuid().nullable(),
  lease_until: z.string().nullable(),
  available_at: z.string(),
  created_at: z.string(),
  updated_at: z.string()
})
export type DeliveryJob = z.infer<typeof deliveryJobSchema>
export type DeliveryDb = SupabaseClient<Database>
type DB = {
  public: {
    Tables: {
      build_delivery_jobs: {
        Row: DeliveryJob
        Insert: never
        Update: never
        Relationships: []
      }
      campaign_controls: {
        Row: {
          tenant_id: string
          mode: 'manual' | 'autopilot' | 'paused'
          revision: number
          actor_id: string
          updated_at: string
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
export const deliveryDb = (db: DeliveryDb) =>
  db as unknown as SupabaseClient<DB>
export const deliveryRpc = (db: DeliveryDb) =>
  db.rpc.bind(db) as unknown as (
    name:
      | 'set_campaign_mode'
      | 'queue_build_delivery'
      | 'change_build_delivery'
      | 'claim_build_delivery'
      | 'save_build_delivery'
      | 'queue_auto_reference'
      | 'reconcile_campaign_pause'
      | 'touch_campaign_automation'
      | 'defer_auto_reference'
      | 'defer_auto_build'
      | 'auto_build_candidates',
    args: Record<string, Json | undefined>
  ) => PromiseLike<{ data: Json | null; error: { code?: string } | null }>
export async function campaignMode(db: DeliveryDb, tenant: string) {
  const r = await deliveryDb(db)
    .from('campaign_controls')
    .select('*')
    .eq('tenant_id', tenant)
    .maybeSingle()
  if (r.error) throw new Error('Campaign controls could not be read.')
  return (
    r.data ?? {
      tenant_id: tenant,
      mode: 'manual' as const,
      revision: 0,
      actor_id: '',
      updated_at: ''
    }
  )
}
