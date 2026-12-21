import 'server-only'
import { assertReferenceScreenshot } from './clone-images'
import { enforceCurrentClonePlan } from './clone-v2-source'
import { isDeepStrictEqual } from 'node:util'
import { z } from 'zod'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database, Json } from '@/lib/supabase/database.types'
import { blueprintSchema } from '@/features/email/design-engine/blueprint'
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
    (job.state !== 'queued' &&
      !(
        job.state === 'unknown' &&
        [
          'Exact reference planning failed: timeout',
          'Exact reference planning failed: cap_reached'
        ].includes(job.error ?? '')
      )) ||
    job.request.document ||
    job.request.intent !== 'exact-clone'
  )
    throw Error(
      'Agent plan requires an unstarted exact job or a planner-only failure'
    )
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
  const original = z
    .object({ base64: z.string().min(1).max(2000000) })
    .parse(job.request.referenceImage)
  await assertReferenceScreenshot(
    Buffer.from(original.base64, 'base64'),
    source
  )
  const { artworks, ...blueprint } = z
    .record(z.string(), z.unknown())
    .parse(input.document)
  const document = blueprintSchema.parse(blueprint)
  const allowed = archive.assets.filter((a) => a.active).map((a) => a.url)
  const layers = checkArtworks(document, artworks, allowed)
  assertExactLayout(source, document, allowed)
  const planned = { ...document, artworks: layers }
  await enforceCurrentClonePlan(db, {
    tenantId: job.tenant_id,
    original: Buffer.from(original.base64, 'base64'),
    document: planned,
    archive,
    rules: (job.request.exactInputs as { rules?: unknown } | undefined)?.rules
  })
  const claimed = await figmaRpc(db)('accept_figma_agent_plan', {
    job: job.id,
    expected_request: job.request as Json,
    planned_document: JSON.parse(JSON.stringify(planned)) as Json
  })
  if (claimed.error || !claimed.data) throw Error('Agent plan claim changed')
  const leased = figmaJobSchema.parse(claimed.data)
  if (
    leased.id !== job.id ||
    leased.tenant_id !== job.tenant_id ||
    leased.actor_id !== job.actor_id ||
    leased.consumer_id !== job.consumer_id ||
    leased.consumer_revision !== job.consumer_revision ||
    leased.request.planOrigin !== 'connected-mcp-agent' ||
    !isDeepStrictEqual(leased.request.document, planned) ||
    leased.state !== 'leased' ||
    !leased.lease_token
  )
    throw Error('Agent plan claim mismatch')
  return leased
}
