import 'server-only'
import { z } from 'zod'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database, Json } from '@/lib/supabase/database.types'
import { cloneTenantConfigSchema, cloneV2Config } from './clone-v2'
import { imageDigest } from './clone-quality'
import type { FigmaJob } from './jobs'

type StageDatabase = {
  public: {
    Tables: {
      figma_clone_settings: {
        Row: { tenant_id: string; config: Json }
        Insert: never
        Update: never
        Relationships: []
      }
      figma_clone_stages: {
        Row: {
          job_id: string
          stage_key: string
          input_digest: string
          state: 'started' | 'complete'
          output: Json | null
        }
        Insert: never
        Update: never
        Relationships: []
      }
    }
    Functions: Record<string, never>
    Views: Record<string, never>
    Enums: Record<string, never>
    CompositeTypes: Record<string, never>
  }
}
/** Default-off tenant configuration lives with GROS; worker machines never need provider keys. */
export async function readCloneRuntime(
  db: SupabaseClient<Database>,
  tenant: string
) {
  const environment = cloneV2Config(tenant)
  if (environment) return environment
  const r = await (db as unknown as SupabaseClient<StageDatabase>)
    .from('figma_clone_settings')
    .select('config')
    .eq('tenant_id', tenant)
    .maybeSingle()
  if (r.error) {
    if (['PGRST205', '42P01'].includes(r.error.code)) return null
    throw Error('Exact clone blocked: runtime configuration unavailable')
  }
  if (!r.data) return null
  const config = cloneTenantConfigSchema.parse(r.data.config)
  if (!config.enabled) return null
  if (config.categories.tenantId !== tenant)
    throw Error('Exact clone blocked: runtime category tenant mismatch')
  return config
}
type StageRpc = (
  name: 'begin_figma_clone_stage' | 'finish_figma_clone_stage',
  args: Record<string, Json | undefined>
) => PromiseLike<{ data: Json | null; error: unknown }>
/** Atomic write-ahead receipts. Independent parallel HTTP requests cannot overwrite a sibling's checkpoint. */
export class CloneStageStore {
  constructor(
    private db: SupabaseClient<Database>,
    private job: Pick<FigmaJob, 'id' | 'lease_token'>
  ) {}
  async latest<T>(prefix: string, schema: z.ZodType<T>): Promise<T | null> {
    z.string()
      .regex(/^[a-zA-Z0-9_-]{1,100}$/)
      .parse(prefix)
    const r = await (this.db as unknown as SupabaseClient<StageDatabase>)
      .from('figma_clone_stages')
      .select('output')
      .eq('job_id', this.job.id)
      .eq('state', 'complete')
      .like('stage_key', prefix + ':%')
      .order('updated_at', { ascending: false })
      .limit(1)
      .maybeSingle()
    if (r.error) throw Error('clone_stage_read_unavailable')
    return r.data ? schema.parse(r.data.output) : null
  }
  /** A new measurement revision may reuse only a completed stage with byte-identical inputs. */
  async matching<T>(
    key: string,
    input: unknown,
    schema: z.ZodType<T>
  ): Promise<T | null> {
    const r = await (this.db as unknown as SupabaseClient<StageDatabase>)
      .from('figma_clone_stages')
      .select('state,input_digest,output')
      .eq('job_id', this.job.id)
      .eq('stage_key', key)
      .maybeSingle()
    if (r.error) throw Error('clone_stage_read_unavailable')
    if (
      !r.data ||
      r.data.state !== 'complete' ||
      r.data.input_digest !== imageDigest(Buffer.from(JSON.stringify(input)))
    )
      return null
    return schema.parse(r.data.output)
  }
  async optional<T>(key: string, schema: z.ZodType<T>): Promise<T | null> {
    const r = await (this.db as unknown as SupabaseClient<StageDatabase>)
      .from('figma_clone_stages')
      .select('state,output')
      .eq('job_id', this.job.id)
      .eq('stage_key', key)
      .maybeSingle()
    if (r.error) throw Error('clone_stage_read_unavailable')
    if (!r.data) return null
    if (r.data.state !== 'complete')
      throw Error('clone_stage_requires_reconciliation:' + key)
    return schema.parse(r.data.output)
  }
  /** Batch inventory only. A pending stage must still pass run()'s input/lease/recovery checks before any execution. */
  async completed<T>(key: string, schema: z.ZodType<T>): Promise<T | null> {
    const r = await (this.db as unknown as SupabaseClient<StageDatabase>)
      .from('figma_clone_stages')
      .select('state,output')
      .eq('job_id', this.job.id)
      .eq('stage_key', key)
      .maybeSingle()
    if (r.error) throw Error('clone_stage_read_unavailable')
    return r.data?.state === 'complete' ? schema.parse(r.data.output) : null
  }
  async read<T>(key: string, schema: z.ZodType<T>) {
    const r = await (this.db as unknown as SupabaseClient<StageDatabase>)
      .from('figma_clone_stages')
      .select('state,output')
      .eq('job_id', this.job.id)
      .eq('stage_key', key)
      .maybeSingle()
    if (r.error || !r.data || r.data.state !== 'complete')
      throw Error('clone_prerequisite_incomplete:' + key)
    return schema.parse(r.data.output)
  }
  async run<T>(
    key: string,
    input: unknown,
    schema: z.ZodType<T>,
    execute: () => Promise<T>,
    recover?: () => Promise<T | null>
  ): Promise<T> {
    if (!this.job.lease_token) throw Error('clone_stage_lease_missing')
    z.string()
      .regex(/^[a-zA-Z0-9:_-]{1,150}$/)
      .parse(key)
    const digest = imageDigest(Buffer.from(JSON.stringify(input))),
      rpc = this.db.rpc.bind(this.db) as unknown as StageRpc,
      args = {
        job: this.job.id,
        lease: this.job.lease_token!,
        stage_key: key,
        input_digest: digest
      }
    const begin = await rpc('begin_figma_clone_stage', args)
    if (begin.error) throw Error('clone_stage_lease_or_input_changed')
    const state = z
      .object({
        fresh: z.boolean(),
        state: z.enum(['started', 'complete']),
        output: z.unknown().nullable()
      })
      .parse(begin.data)
    if (!state.fresh && state.state === 'complete')
      return schema.parse(state.output)
    const recovered = !state.fresh ? await recover?.() : null
    if (!state.fresh && recovered == null)
      throw Error('clone_stage_requires_reconciliation:' + key)
    const output = schema.parse(state.fresh ? await execute() : recovered)
    const saved = await rpc('finish_figma_clone_stage', {
      ...args,
      output: JSON.parse(JSON.stringify(output)) as Json
    })
    if (saved.error || saved.data !== true)
      throw Error('clone_stage_completion_lost_lease')
    return output
  }
}
