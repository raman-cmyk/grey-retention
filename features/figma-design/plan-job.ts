import { cloneDesignProvider } from './clone-design-provider'
import { planExactSections } from './section-plan'
import { assertReferenceScreenshot } from './clone-images'
import { enforceCurrentClonePlan } from './clone-v2-source'
import { ClonePlanBlocked } from './clone-plan-gates'
import type { ArtworkDocument } from './artwork'
import { brandVisualAssets } from './visual-assets'
import 'server-only'
import { z } from 'zod'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database, Json } from '@/lib/supabase/database.types'
import {
  SupabaseMemoryStore,
  SupabaseRunLog
} from '@/features/agents/supabase-stores'
import { SupabaseBudgetLedger } from '@/features/ai/budget-ledger'
import { runAi } from '@/features/ai/run'
import { blueprintSchema } from '@/features/email/design-engine/blueprint'
import { workspaceSchema } from './workspace'
import { brandArchiveSchema } from './archive'
import { planExactClone, exactCloneAgent } from './exact-clone'
import { workerBrandContext } from './prepare'
import { figmaTable, type FigmaJob } from './jobs'
/** Runs once under the already-exclusive Figma job lease, never during click/poll packet preparation. */
export async function planClaimedExactJob(
  db: SupabaseClient<Database>,
  job: FigmaJob
): Promise<FigmaJob> {
  if (job.request.intent !== 'exact-clone') {
    if (job.consumer_kind === 'reference_campaign' || job.request.reference)
      throw Error('Legacy reference remix requires a new exact-clone request')
    return job
  }
  if (
    job.state !== 'leased' ||
    !job.lease_token ||
    !job.lease_until ||
    Date.parse(job.lease_until) <= Date.now()
  )
    throw Error('Exact clone planning requires a live lease')
  const lease = job.lease_token
  await workerBrandContext(db, job.tenant_id, job.actor_id)
  const p = job.request,
    original = z
      .object({
        mediaType: z.enum(['image/jpeg', 'image/png', 'image/webp']),
        base64: z.string().min(1).max(2000000)
      })
      .parse(p.referenceImage)
  const source = blueprintSchema.parse(
    z.object({ source: blueprintSchema }).parse(p.swap).source
  )
  try {
    await assertReferenceScreenshot(
      Buffer.from(original.base64, 'base64'),
      source
    )
  } catch {
    throw Error(
      'Exact clone blocked: the original screenshot and saved layout do not form a verified source pair. Refresh the reference measurements before designing. No model call was made.'
    )
  }
  const workspace = workspaceSchema.parse(p.workspace),
    archive = brandArchiveSchema.parse(p.archive)
  if (
    workspace.tenantId !== job.tenant_id ||
    archive.tenantId !== job.tenant_id
  )
    throw Error('Wrong exact clone tenant')
  const inputs = z
    .object({
      rules: z.unknown(),
      copy: z.unknown(),
      selectedProductIds: z.array(z.string()).optional()
    })
    .parse(p.exactInputs)
  let progressRequest = { ...job.request }
  const gate = async (document: ArtworkDocument) => {
    try {
      await enforceCurrentClonePlan(db, {
        tenantId: job.tenant_id,
        original: Buffer.from(original.base64, 'base64'),
        document,
        archive,
        rules: inputs.rules
      })
    } catch (error) {
      if (error instanceof ClonePlanBlocked) {
        const saved = await figmaTable(db)
          .update({
            request: JSON.parse(
              JSON.stringify({
                ...progressRequest,
                clonePlanGates: error.failures,
                cloneRejectedDocument: document
              })
            ) as Json
          })
          .eq('id', job.id)
          .eq('tenant_id', job.tenant_id)
          .eq('state', 'leased')
          .eq('lease_token', lease)
          .gt('lease_until', new Date().toISOString())
          .select('id')
          .maybeSingle()
        if (saved.error || !saved.data)
          throw Error('Exact clone blocked: gate report lost its lease.')
      }
      throw error
    }
  }
  if (job.request.document) {
    await gate(job.request.document as ArtworkDocument)
    return job
  }
  const selected = inputs.selectedProductIds
    ? new Set(inputs.selectedProductIds)
    : null
  const designArchive = selected
    ? {
        ...archive,
        assets: archive.assets.filter((asset) => {
          if (asset.kind === 'product') return selected.has(asset.id)
          if (asset.kind === 'cutout')
            return (
              typeof asset.details.productId === 'string' &&
              selected.has(asset.details.productId)
            )
          return true
        })
      }
    : archive
  const ledger = new SupabaseBudgetLedger(db)
  const provider = cloneDesignProvider(job.request)
  const visuals = await brandVisualAssets(
    designArchive,
    z.array(z.string()).parse(p.assetHosts ?? [])
  )
  const document = await planExactSections(
    {
      reference: source,
      original,
      visuals,
      workspace,
      archive: designArchive,
      rules: inputs.rules,
      copy: inputs.copy
    },
    {
      version: exactCloneAgent.version,
      previous: job.request.exactSlices,
      save: async (state) => {
        progressRequest = {
          ...progressRequest,
          exactSlices: JSON.parse(JSON.stringify(state))
        }
        const saved = await figmaTable(db)
          .update({
            request: JSON.parse(JSON.stringify(progressRequest)) as Json
          })
          .eq('id', job.id)
          .eq('tenant_id', job.tenant_id)
          .eq('state', 'leased')
          .eq('lease_token', lease)
          .gt('lease_until', new Date().toISOString())
          .select('id')
          .maybeSingle()
        if (saved.error || !saved.data)
          throw Error('Exact clone checkpoint lost its lease')
      },
      plan: (part, index) =>
        planExactClone(part, {
          tenantId: job.tenant_id,
          industry: null,
          callerKey: `figma-exact:${job.id}:part:${index}`,
          memory: new SupabaseMemoryStore(db),
          log: new SupabaseRunLog(db),
          ai: (call) =>
            runAi(
              {
                ...call,
                budgetGroup: { kind: 'reference-email', id: job.consumer_id }
              },
              {
                ledger,
                env:
                  provider === 'anthropic'
                    ? { ...process.env, AI_V2_PROVIDER: provider }
                    : process.env,
                timeoutMs: 75000
              }
            )
        })
    }
  )
  await gate(document)
  const request = {
    ...progressRequest,
    mode: 'document',
    document,
    exactPromptVersion: exactCloneAgent.version,
    brandVisualIndex: visuals.map((v) => v.assets)
  }
  const saved = await figmaTable(db)
    .update({ request: JSON.parse(JSON.stringify(request)) as Json })
    .eq('id', job.id)
    .eq('tenant_id', job.tenant_id)
    .eq('state', 'leased')
    .eq('lease_token', lease)
    .gt('lease_until', new Date().toISOString())
    .select('id')
    .maybeSingle()
  if (saved.error || !saved.data)
    throw Error(
      'Exact clone plan could not be committed; reconcile before retrying'
    )
  return { ...job, request }
}
