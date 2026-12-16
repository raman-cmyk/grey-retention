import 'server-only'
import {
  cloneDesignBudgetPauseSchema,
  cloneBudgetPauseMessage
} from './clone-budget-schema'
import { z } from 'zod'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database, Json } from '@/lib/supabase/database.types'
export const figmaDesignEnabled = (env: NodeJS.ProcessEnv = process.env) =>
  env.FIGMA_DESIGN_BACKEND === 'mcp'
export const designConsumers = [
  'reference_campaign',
  'email_build',
  'chat',
  'email_rewrite'
] as const
export const figmaReceiptSchema = z.object({
  artworkText: z.string().max(60000).optional(),
  draft: z.object({
    subject: z.string().min(1).max(120),
    preview: z.string().max(200),
    html: z.string().min(1).max(50000),
    links: z.array(z.url()).max(100)
  }),
  figma: z
    .object({
      fileKey: z.string().regex(/^[A-Za-z0-9_-]{5,128}$/),
      frameId: z.string().regex(/^\d+:\d+$/),
      url: z.url(),
      pages: z.array(z.object({ id: z.string(), name: z.string() })).optional()
    })
    .refine(
      (f) =>
        f.url ===
        `https://www.figma.com/design/${f.fileKey}?node-id=${f.frameId.replace(':', '-')}`,
      'Figma URL must match the exported file and frame'
    ),
  artifacts: z
    .object({ desktopPath: z.string(), phonePath: z.string() })
    .optional()
})
export type FigmaReceipt = z.infer<typeof figmaReceiptSchema>
export const figmaJobSchema = z.object({
  id: z.uuid(),
  tenant_id: z.uuid(),
  actor_id: z.uuid(),
  consumer_kind: z.enum(designConsumers),
  consumer_id: z.uuid(),
  consumer_revision: z.int().positive(),
  request: z.record(z.string(), z.unknown()),
  state: z.enum(['queued', 'leased', 'ready', 'failed', 'unknown']),
  result: z.unknown().nullable(),
  error: z.string().nullable(),
  lease_token: z.uuid().nullable(),
  lease_until: z.string().nullable()
})
export type FigmaJob = z.infer<typeof figmaJobSchema>
type Db = SupabaseClient<Database>
type FigmaDatabase = {
  public: {
    Tables: {
      figma_design_jobs: {
        Row: FigmaJob
        Insert: never
        Update: { request: Json }
        Relationships: []
      }
      figma_brand_workspaces: {
        Row: {
          tenant_id: string
          file_key: string
          plan_key: string
          pages: Json
          archive_revision: string | null
          enabled: boolean
        }
        Insert: never
        Update: never
        Relationships: []
      }
    }
    Views: Record<string, never>
    Enums: Record<string, never>
    CompositeTypes: Record<string, never>
    Functions: Record<string, never>
  }
}
export const figmaTable = (db: Db) =>
  (db as unknown as SupabaseClient<FigmaDatabase>).from('figma_design_jobs')
export const figmaWorkspaces = (db: Db) =>
  (db as unknown as SupabaseClient<FigmaDatabase>).from(
    'figma_brand_workspaces'
  )
export const figmaRpc = (db: Db) =>
  db.rpc.bind(db) as unknown as (
    name:
      | 'request_figma_design'
      | 'claim_figma_design'
      | 'accept_figma_agent_plan'
      | 'heartbeat_figma_design'
      | 'pause_figma_design_budget'
      | 'register_figma_workspace'
      | 'finish_figma_design',
    args: Record<string, Json | undefined>
  ) => PromiseLike<{
    data: Json | null
    error: { code?: string; message?: string } | null
  }>
export type DesignConsumer = {
  tenantId: string
  actorId: string
  kind: (typeof designConsumers)[number]
  id: string
  revision: number
}
export async function readFigmaJob(db: Db, c: DesignConsumer) {
  const r = await figmaTable(db)
    .select('*')
    .eq('tenant_id', c.tenantId)
    .eq('actor_id', c.actorId)
    .eq('consumer_kind', c.kind)
    .eq('consumer_id', c.id)
    .eq('consumer_revision', c.revision)
    .maybeSingle()
  if (r.error) throw new Error('Figma design queue unavailable')
  return r.data ? figmaJobSchema.parse(r.data) : null
}
export async function queueFigmaDesign(
  db: Db,
  c: DesignConsumer,
  prepare: () => Promise<unknown>
) {
  const old = await readFigmaJob(db, c)
  if (old) return old
  const packet = await prepare()
  const r = await figmaRpc(db)('request_figma_design', {
    t: c.tenantId,
    actor: c.actorId,
    consumer: c.kind,
    object_id: c.id,
    revision: c.revision,
    packet: packet as Json
  })
  if (r.error || typeof r.data !== 'string')
    throw new Error('The Figma design could not be queued. Nothing was sent.')
  const saved = await readFigmaJob(db, c)
  if (!saved) throw new Error('Figma design checkpoint unavailable')
  return saved
}
export function figmaOutcome(job: FigmaJob) {
  if (
    (job.consumer_kind === 'reference_campaign' || job.request.reference) &&
    job.request.intent !== 'exact-clone'
  )
    return {
      kind: 'blocked' as const,
      message:
        'This older draft used a remix. Start a new exact-reference clone; the generic result was not reused.'
    }
  if (job.state === 'ready')
    return {
      kind: 'ready' as const,
      job: job.id,
      result: figmaReceiptSchema.parse(job.result)
    }
  if (job.state === 'failed' || job.state === 'unknown')
    return {
      kind: 'blocked' as const,
      message: job.error ?? 'The Figma design needs review before retrying.'
    }
  return {
    kind: 'waiting' as const,
    job: job.id,
    message:
      job.state === 'queued' &&
      cloneDesignBudgetPauseSchema.safeParse(job.request.cloneBudgetPause)
        .success
        ? cloneBudgetPauseMessage
        : 'Designing in Figma with your brand workspace'
  }
}
