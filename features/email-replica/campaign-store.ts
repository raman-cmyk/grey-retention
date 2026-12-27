import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database, Json } from '@/lib/supabase/database.types'
import {
  referenceCampaignSchema,
  type ReferenceCampaign
} from './campaign-contract'

export type CampaignDb = SupabaseClient<Database>
type CampaignDatabase = {
  public: {
    Views: Record<string, never>
    Functions: Record<string, never>
    Enums: Record<string, never>
    CompositeTypes: Record<string, never>
    Tables: {
      reference_campaigns: {
        Row: ReferenceCampaign & { created_at: string; updated_at: string }
        Insert: never
        Update: never
        Relationships: []
      }
    }
  }
}
export const campaignTable = (db: CampaignDb) =>
  (db as unknown as SupabaseClient<CampaignDatabase>).from(
    'reference_campaigns'
  )
export const campaignRpc = (db: CampaignDb) =>
  db.rpc.bind(db) as unknown as (
    name:
      | 'begin_client_design_campaign'
      | 'claim_reference_campaign'
      | 'save_reference_campaign_progress'
      | 'save_reference_v9_progress'
      | 'edit_reference_campaign'
      | 'queue_reference_campaign'
      | 'retry_reference_campaign'
      | 'queue_reference_pullback'
      | 'finish_reference_pullback',
    args: Record<string, Json | undefined>
  ) => PromiseLike<{
    data: Json | null
    error: { code?: string; message?: string } | null
  }>
/** No such campaign for this person in this workspace (a real 404). */
export class ReferenceCampaignMissing extends Error {}
export async function ownReferenceCampaign(
  db: CampaignDb,
  tenant: string,
  actor: string,
  id: string
) {
  const result = await campaignTable(db)
    .select('*')
    .eq('tenant_id', tenant)
    .eq('actor_id', actor)
    .eq('id', id)
    .maybeSingle()
  if (result.error)
    throw new Error('This campaign is unavailable in this workspace.')
  if (!result.data)
    throw new ReferenceCampaignMissing(
      'This campaign is unavailable in this workspace.'
    )
  return referenceCampaignSchema.parse(result.data)
}
export async function saveCampaignProgress(
  db: CampaignDb,
  row: ReferenceCampaign,
  patch: Record<string, unknown>,
  release = false
) {
  const r = await campaignRpc(db)('save_reference_campaign_progress', {
    campaign: row.id,
    lease: row.lease_token!,
    patch: patch as Json,
    release
  })
  if (r.error)
    throw new Error(
      'This campaign changed in another session. Reopen it to continue.'
    )
}
export async function storeCampaignFile(
  db: CampaignDb,
  row: ReferenceCampaign,
  name: string,
  bytes: Uint8Array,
  type: string
) {
  const path = `${row.tenant_id}/${row.id}/${name}`
  const uploaded = await db.storage
    .from('reference-campaigns')
    .upload(path, bytes, { contentType: type, upsert: true })
  if (uploaded.error)
    throw new Error(
      'The rendered design could not be saved. Retry this campaign.'
    )
  return path
}
