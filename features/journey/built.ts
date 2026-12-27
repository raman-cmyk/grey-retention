import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { z } from 'zod'
import { previewFooterTags } from '@/features/blocks/klaviyo-tags'
import { originalPreviewHtml } from '@/features/inbox/original-preview-html'
import { cleanOrigin } from '@/features/popups/content'
import type { Database } from '@/lib/supabase/database.types'
import { fillCartBlock } from './cart-block'
import { flowKinds, recipes, type FlowKind } from './recipes'
import { fallbackName } from './step'

/**
 * FLOW-102: the flows GROS is building for this store. They live in GROS
 * only: nothing here is in Klaviyo yet.
 */
export const journeyBuildOn = (env: NodeJS.ProcessEnv = process.env) =>
  env.JOURNEY_BUILD?.trim() === 'on'

const messageRow = z.object({
  position: z.int(),
  wait_hours: z.int(),
  job: z.uuid(),
  status: z.string(),
  working: z.boolean(),
  revision: z.int(),
  problem: z.string().nullable(),
  subject: z.string().nullable(),
  preview: z.string().nullable(),
  html: z.string().nullable()
})
const flowRow = z.object({
  id: z.uuid(),
  kind: z.enum(flowKinds),
  created_at: z.string(),
  mine: z.boolean(),
  messages: z.array(messageRow)
})

/** Where one email of a flow stands, in the owner's terms. */
export type EmailState = 'waiting' | 'designing' | 'stopped' | 'look' | 'ready'
export type BuiltEmail = {
  position: number
  waitHours: number
  job: string
  state: EmailState
  title: string
  subject: string | null
  preview: string | null
  problem: string | null
  html: string | null
}
export type BuiltFlow = {
  id: string
  kind: FlowKind
  name: string
  emails: BuiltEmail[]
  ready: number
}

function emailState(m: z.infer<typeof messageRow>): EmailState {
  if (m.status === 'awaiting_approval') return 'ready'
  if (m.status === 'needs_you') return 'look'
  if (m.status === 'queued') return 'waiting'
  return m.working ? 'designing' : 'stopped'
}

type Db = SupabaseClient<Database>
const rpc = (db: Db) =>
  db.rpc.bind(db) as unknown as (
    name: 'journey_flows_built' | 'begin_journey_flow' | 'cancel_journey_flow',
    args: Record<string, unknown>
  ) => Promise<{ data: unknown; error: { code?: string } | null }>
export const journeyRpc = rpc

function built(row: z.infer<typeof flowRow>): BuiltFlow {
  const recipe = recipes[row.kind]
  const emails = row.messages.map((m) => ({
    position: m.position,
    waitHours: m.wait_hours,
    job: m.job,
    state: emailState(m),
    title: recipe.steps[m.position - 1]?.title ?? `Email ${m.position}`,
    subject: m.subject,
    preview: m.preview,
    problem: m.problem,
    html: m.html
  }))
  return {
    id: row.id,
    kind: row.kind,
    name: recipe.name,
    emails,
    ready: emails.filter((e) => e.state === 'ready').length
  }
}

/** Every flow GROS is building for the store, without the emails' designs. */
export async function builtFlows(db: Db, tenantId: string) {
  const read = await rpc(db)('journey_flows_built', { t: tenantId })
  if (read.error) return []
  return (z.array(flowRow).safeParse(read.data).data ?? []).map(built)
}

export async function builtFlow(db: Db, tenantId: string, id: string) {
  if (!z.uuid().safeParse(id).success) return null
  const read = await rpc(db)('journey_flows_built', {
    t: tenantId,
    only_flow: id
  })
  if (read.error) return null
  const row = z.array(flowRow).safeParse(read.data).data?.[0]
  return row ? built(row) : null
}

/** The store's name and site, for the footer and the links of a preview. */
export async function builtStore(db: Db, tenantId: string) {
  const brand = await db
    .from('brand_profiles')
    .select('domain,brand_name')
    .eq('tenant_id', tenantId)
    .maybeSingle()
  const host = brand.data?.domain
    ?.trim()
    .replace(/^https?:\/\//i, '')
    .replace(/\/.*$/, '')
  return {
    name: brand.data?.brand_name ?? null,
    site: host ? cleanOrigin(`https://${host}`) : null
  }
}

/**
 * An email's design, safe to show. `sample` shows the stand-in product
 * Claude designed with; `plain` is what a reader gets when Klaviyo has no
 * product details for their cart.
 */
export function builtPreview(
  html: string,
  version: 'sample' | 'plain',
  store: { name: string | null; site: string | null }
) {
  const shown =
    version === 'plain'
      ? fillCartBlock(html, { name: fallbackName, link: store.site })
      : html
  return originalPreviewHtml(previewFooterTags(shown, store.name))
}
