import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database, Json } from '@/lib/supabase/database.types'
import type { BrandDesignSocial, DesignFact } from './brand-kit'
import type { FlowPack } from '@/features/journey/flow-pack'
import type { CampaignDirection } from './campaign-direction'

export type ClientDesignDb = SupabaseClient<Database>
export type DesignActor = { tenant_id: string; actor_id: string }
export type DesignJob = {
  id: string
  tenant_id: string
  campaign_id: string
  type:
    | 'steal'
    | 'one_message'
    | 'sequence_step'
    | 'onboard_brand'
    | 'label_reference'
  status: string
  problem: string | null
  build_by: string
  send_at: string | null
  lease: string | null
  lease_until: string | null
  worker: string | null
  attempts: number
  try_count: number
  playbook: {
    version: string
    text: string
    skill_pack?: string
    copy_stage?: number
    editorial_stage?: 1
    campaign_direction?: CampaignDirection
    product_placements?: 1
    creative_adaptation?: 1
    whole_email_review?: number
    reference_scale?: 2
    /** FLOW-102: the flow rules were added to this playbook. */
    flow_step?: 1
    /**
     * FLOW-DESIGN-001: a flow email made the flow way: words first, then the
     * owner's design pack, with no installed skill and no reference to copy.
     */
    flow_design?: 1
    /** The look of the flow; null when the owner has not chosen one. */
    flow_pack?: FlowPack | null
  } | null
}
export type DesignAsset = {
  id: string
  job_id: string
  path: string
  source_url: string
  role: 'catalog' | 'generated' | 'lifestyle' | 'design'
  product_id: string | null
  source_photo_id: string | null
  uploaded_at: string | null
}
type Credential = DesignActor & {
  id: string
  code_hash: string | null
  challenge: string | null
  access_hash: string | null
  access_expires: string | null
  refresh_expires: string | null
  last_seen_at: string | null
  revoked_at: string | null
}
type Table<R, Relations extends object[] = []> = {
  Row: R
  Insert: Partial<R>
  Update: Partial<R>
  Relationships: Relations
}
type DesignDatabase = {
  public: {
    Tables: {
      brand_design_facts: Table<DesignFact & { tenant_id: string }>
      brand_design_socials: Table<BrandDesignSocial & { tenant_id: string }>
      client_design_gemini_backgrounds: Table<{ tenant_id: string }>
      client_design_jobs: Table<DesignJob & { created_at: string }>
      client_design_assets: Table<
        DesignAsset,
        [
          {
            foreignKeyName: 'client_design_assets_job_id_fkey'
            columns: ['job_id']
            isOneToOne: false
            referencedRelation: 'client_design_jobs'
            referencedColumns: ['id']
          }
        ]
      >
      client_design_credentials: Table<Credential>
      client_design_submissions: Table<{
        id: string
        job_id: string
        version: number
        digest: string
        design: Json
        qa: Json
      }>
    }
    Views: Record<string, never>
    Functions: Record<string, never>
    Enums: Record<string, never>
    CompositeTypes: Record<string, never>
  }
}

export const designDb = (db: ClientDesignDb) =>
  db as unknown as SupabaseClient<DesignDatabase>
const rpc = (db: ClientDesignDb) =>
  db.rpc.bind(db) as unknown as (
    fn:
      | 'exchange_client_design_grant'
      | 'client_design_claim'
      | 'client_design_add_asset'
      | 'client_design_submit'
      | 'client_design_submit_text'
      | 'client_design_problem'
      | 'client_design_renew'
      | 'client_design_keep_draft'
      | 'client_design_complete_upload',
    args: Record<string, Json>
  ) => PromiseLike<{ error: { code?: string } | null; data: Json | null }>

export async function designRpc(
  db: ClientDesignDb,
  fn: Parameters<ReturnType<typeof rpc>>[0],
  args: Record<string, Json>
) {
  const result = await rpc(db)(fn, args)
  if (result.error)
    throw new Error(
      result.error.code === 'PT409'
        ? 'This design changed or its claim expired. Check the saved job.'
        : 'The design operation could not be completed.'
    )
  return result.data
}

export async function ownDesignJob(
  db: ClientDesignDb,
  actor: DesignActor,
  id: string
) {
  const result = await designDb(db)
    .from('client_design_jobs')
    .select('*')
    .eq('tenant_id', actor.tenant_id)
    .eq('id', id)
    .maybeSingle()
  if (!result.data || result.error)
    throw new Error('This design job is unavailable.')
  return result.data
}

export function checkLease(job: DesignJob, actor: DesignActor, lease: string) {
  if (
    job.worker !== actor.actor_id ||
    job.lease !== lease ||
    !job.lease_until ||
    Date.parse(job.lease_until) <= Date.now() ||
    !['claimed', 'qa_failed', 'needs_you'].includes(job.status)
  )
    throw new Error('Claim this design job before making changes.')
}
