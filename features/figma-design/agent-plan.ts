import 'server-only'
import { z } from 'zod'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database, Json } from '@/lib/supabase/database.types'
import { blueprintSchema } from '@/features/design-engine/blueprint'
import { checkArtworks } from './artwork'
import { assertExactLayout } from './exact-layout'
import { brandArchiveSchema } from './archive'
import { figmaJobSchema, figmaRpc, figmaTable } from './jobs'
import { workerBrandContext } from './prepare'
const command = z.strictObject({ job: z.uuid(), document: z.unknown() })
/** A trusted MCP agent may supply the plan; this path never calls a creative provider. */
export async function acceptAgentPlan(
  db: SupabaseClient<Database>,
  raw: unknown
) {
  const input = command.parse(raw)
  const read = await figmaTable(db)
    .select('*')
    .eq('id', input.job)
    .maybeSingle()
  if (read.error || !read.data) throw Error('Agent plan job unavailable')
  const job = figmaJobSchema.parse(read.data)
  if (
    job.state !== 'queued' ||
    job.request.document ||
    job.request.intent !== 'exact-clone'
  )
    throw Error('Agent plan requires a reconciled queued exact job')
  await workerBrandContext(db, job.tenant_id, job.actor_id)
  if (
    !z
      .object({ base64: z.string().min(1) })
      .safeParse(job.request.referenceImage).success
  )
    throw Error('Original reference required')
  const archive = brandArchiveSchema.parse(job.request.archive)
  if (archive.tenantId !== job.tenant_id) throw Error('Wrong agent plan tenant')
  const source = z
    .object({ source: blueprintSchema })
    .parse(job.request.swap).source
  const { artworks, ...blueprint } = z
    .record(z.string(), z.unknown())
    .parse(input.document)
  const document = blueprintSchema.parse(blueprint)
  const allowed = archive.assets.filter((a) => a.active).map((a) => a.url)
  const layers = checkArtworks(document, artworks, allowed)
  assertExactLayout(source, document, allowed)
  const claimed = await figmaRpc(db)('claim_figma_design', { job: job.id })
  if (claimed.error || !claimed.data) throw Error('Agent plan claim changed')
  const leased = figmaJobSchema.parse(claimed.data)
  if (
    leased.id !== job.id ||
    leased.tenant_id !== job.tenant_id ||
    leased.actor_id !== job.actor_id ||
    leased.consumer_id !== job.consumer_id ||
    leased.consumer_revision !== job.consumer_revision ||
    JSON.stringify(leased.request) !== JSON.stringify(job.request) ||
    leased.state !== 'leased' ||
    !leased.lease_token
  )
    throw Error('Agent plan claim mismatch')
  const request = {
    ...leased.request,
    mode: 'document',
    document: { ...document, artworks: layers },
    planOrigin: 'connected-mcp-agent',
    exactPromptVersion: 'connected-mcp-agent/1'
  }
  const saved = await figmaTable(db)
    .update({ request: JSON.parse(JSON.stringify(request)) as Json })
    .eq('id', leased.id)
    .eq('tenant_id', leased.tenant_id)
    .eq('state', 'leased')
    .eq('lease_token', leased.lease_token)
    .gt('lease_until', new Date().toISOString())
    .select('id')
    .maybeSingle()
  if (saved.error || !saved.data)
    throw Error('Agent plan lost its lease; reconcile before retrying')
  return { ...leased, request }
}
