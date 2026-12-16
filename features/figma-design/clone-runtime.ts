import 'server-only'
import sharp from 'sharp'
import { z } from 'zod'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import { runAgent } from '@/features/agents/runtime'
import {
  SupabaseMemoryStore,
  SupabaseRunLog
} from '@/features/agents/supabase-stores'
import { SupabaseBudgetLedger } from '@/features/ai/budget-ledger'
import { runAi } from '@/features/ai/run'
import { aiAvailability } from '@/features/ai/setup'
import { blueprintSchema } from '@/features/design-engine/blueprint'
import { workerBrandContext } from './prepare'
import { figmaTable, figmaJobSchema, type FigmaJob } from './jobs'
import { cloneBoxSchema, imageDigest } from './clone-quality'
import { detectedSectionSchema } from './clone-detection'
import {
  verifyMeasuredReference,
  type MeasuredReferenceSection
} from './clone-measure-reference'
import {
  measuredReferenceAnalyst,
  validateMeasuredAnalysis
} from './clone-reference-analysis'
import { measuredReferenceAnalysisSchema } from './clone-reference-analysis-schema'
import { CloneStageStore, readCloneRuntime } from './clone-stage-store'

export const storedMeasurementsSchema = z.object({
  sourceDigest: z.string().regex(/^[a-f0-9]{64}$/),
  sections: z
    .array(
      z.strictObject({
        index: z.int().nonnegative(),
        id: z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/),
        box: cloneBoxSchema,
        measurement: detectedSectionSchema
      })
    )
    .min(1)
    .max(100)
})
const command = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('measure'),
    job: z.uuid(),
    lease: z.uuid(),
    measurements: storedMeasurementsSchema
  }),
  z.strictObject({
    action: z.literal('analyse'),
    job: z.uuid(),
    lease: z.uuid(),
    sectionId: z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/)
  }),
  z.strictObject({
    action: z.literal('read'),
    job: z.uuid(),
    lease: z.uuid(),
    key: z.string().regex(/^[a-zA-Z0-9:_-]{1,150}$/)
  })
])
async function leasedJob(
  db: SupabaseClient<Database>,
  id: string,
  lease: string
) {
  const r = await figmaTable(db).select('*').eq('id', id).maybeSingle()
  if (r.error || !r.data) throw Error('clone_job_unavailable')
  const job = figmaJobSchema.parse(r.data)
  if (
    job.state !== 'leased' ||
    job.lease_token !== lease ||
    !job.lease_until ||
    Date.parse(job.lease_until) <= Date.now() ||
    job.request.intent !== 'exact-clone'
  )
    throw Error('clone_job_lease_changed')
  await workerBrandContext(db, job.tenant_id, job.actor_id)
  if (!(await readCloneRuntime(db, job.tenant_id)))
    throw Error('clone_v2_disabled')
  return job
}
function originalFor(job: FigmaJob) {
  const source = z
    .object({
      referenceImage: z.object({ base64: z.string().min(1).max(2000000) }),
      swap: z.object({ source: blueprintSchema })
    })
    .parse(job.request)
  return {
    source: Buffer.from(source.referenceImage.base64, 'base64'),
    blueprint: source.swap.source
  }
}
async function hydrated(
  job: FigmaJob,
  data: z.infer<typeof storedMeasurementsSchema>
): Promise<MeasuredReferenceSection[]> {
  const original = originalFor(job)
  if (data.sourceDigest !== imageDigest(original.source))
    throw Error('clone_measurement_source_changed')
  const png = await sharp(original.source)
    .flatten({ background: '#ffffff' })
    .removeAlpha()
    .png()
    .toBuffer()
  const sections = []
  for (const section of data.sections) {
    const top = Math.round(section.box.y),
      height = Math.round(section.box.y + section.box.height) - top
    sections.push({
      ...section,
      png: await sharp(png)
        .extract({ left: 0, top, width: original.blueprint.width, height })
        .png()
        .toBuffer()
    })
  }
  const verified = await verifyMeasuredReference(
    original.source,
    original.blueprint,
    sections
  )
  if (!verified.geometryCertified)
    throw Error('clone_source_requires_canonical_refresh')
  return sections
}
/** Fixed stage actions only: never a public prompt proxy or a provider-key export. */
export async function runCloneRuntime(
  db: SupabaseClient<Database>,
  raw: unknown
) {
  const input = command.parse(raw),
    job = await leasedJob(db, input.job, input.lease),
    store = new CloneStageStore(db, job)
  if (input.action === 'read')
    return { output: await store.read(input.key, z.unknown()) }
  if (input.action === 'measure') {
    await hydrated(job, input.measurements)
    const output = await store.run(
      'measure',
      input.measurements,
      storedMeasurementsSchema,
      async () => input.measurements
    )
    return { stored: true, regions: output.sections.length }
  }
  if (job.consumer_kind !== 'reference_campaign')
    throw Error('clone_reference_budget_identity_required')
  if (
    !aiAvailability('plan', { ...process.env, AI_V2_PROVIDER: 'gemini' }).live
  )
    throw Error('clone_gemini_runtime_unavailable')
  const data = await store.read('measure', storedMeasurementsSchema),
    sections = await hydrated(job, data),
    index = sections.findIndex((s) => s.id === input.sectionId)
  if (index < 0) throw Error('clone_unknown_section')
  const section = sections[index],
    memory = new SupabaseMemoryStore(db),
    ledger = new SupabaseBudgetLedger(db),
    edit = await memory.promptEdit(measuredReferenceAnalyst.name)
  const answer = await store.run(
    'analyse:' + section.id,
    {
      version: measuredReferenceAnalyst.version,
      measurement: section.measurement,
      promptEdit: edit
    },
    measuredReferenceAnalysisSchema,
    async () => {
      const result = await runAgent(
        {
          ...measuredReferenceAnalyst,
          maxOutputTokens: Math.min(
            24000,
            Math.max(6000, section.measurement.elements.length * 230)
          )
        },
        {
          section_index: section.index,
          section_box: section.box,
          measurement: section.measurement,
          images: [
            section,
            ...[sections[index - 1], sections[index + 1]].filter(Boolean)
          ].map((s) => ({
            mediaType: 'image/png' as const,
            base64: s.png.toString('base64')
          }))
        },
        {
          tenantId: job.tenant_id,
          industry: null,
          callerKey: 'clone:' + job.id + ':analyse:' + section.id,
          memory: {
            rulesFor: (i) => memory.rulesFor(i),
            brandBook: (id) => memory.brandBook(id),
            promptEdit: async (key) =>
              key === measuredReferenceAnalyst.name
                ? edit
                : memory.promptEdit(key)
          },
          log: new SupabaseRunLog(db),
          ai: (call) =>
            runAi(
              {
                ...call,
                budgetGroup: { kind: 'reference-email', id: job.consumer_id }
              },
              {
                ledger,
                env: { ...process.env, AI_V2_PROVIDER: 'gemini' },
                timeoutMs: 75000
              }
            )
        }
      )
      if (!result.ok) throw Error('clone_analyst_unresolved:' + result.code)
      if (result.provider !== 'gemini')
        throw Error('clone_analyst_requires_gemini')
      return validateMeasuredAnalysis(result.output, section).analysis
    }
  )
  return { output: validateMeasuredAnalysis(answer, section) }
}
