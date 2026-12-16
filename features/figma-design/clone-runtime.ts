import { recoverMeasuredAnalysis } from './clone-analysis-recovery'
import 'server-only'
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
import { workerBrandContext } from './prepare'
import { figmaTable, figmaJobSchema } from './jobs'
import {
  measuredReferenceAnalyst,
  validateMeasuredAnalysis,
  bindMeasuredAnalysis
} from './clone-reference-analysis'
import { measuredReferenceAnalysisSchema } from './clone-reference-analysis-schema'
import { CloneStageStore, readCloneRuntime } from './clone-stage-store'
import {
  storedMeasurementsSchema,
  hydrated,
  latestCloneMeasurements
} from './clone-runtime-source'
import {
  clonePlanningCommands,
  runClonePlanning
} from './clone-planning-runtime'

const command = z.discriminatedUnion('action', [
  ...clonePlanningCommands,
  z.strictObject({
    action: z.literal('measure'),
    job: z.uuid(),
    lease: z.uuid(),
    measurements: storedMeasurementsSchema,
    revision: z.int().min(0).max(3).default(0)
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
/** Fixed stage actions only: never a public prompt proxy or a provider-key export. */
export async function runCloneRuntime(
  db: SupabaseClient<Database>,
  raw: unknown
) {
  const input = command.parse(raw),
    job = await leasedJob(db, input.job, input.lease),
    store = new CloneStageStore(db, job)
  if (
    input.action === 'map' ||
    input.action === 'fonts' ||
    input.action === 'font-probes' ||
    input.action === 'copy' ||
    input.action === 'fit' ||
    input.action === 'design' ||
    input.action === 'flag'
  )
    return runClonePlanning(db, job, store, input)
  if (input.action === 'read')
    return { output: await store.read(input.key, z.unknown()) }
  if (input.action === 'measure') {
    await hydrated(job, input.measurements)
    if (input.revision)
      await store.read(
        input.revision === 1 ? 'measure' : 'measure:' + (input.revision - 1),
        storedMeasurementsSchema
      )
    const output = await store.run(
      'measure' + (input.revision ? ':' + input.revision : ''),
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
  const { data, suffix } = await latestCloneMeasurements(store),
    sections = await hydrated(job, data),
    index = sections.findIndex((s) => s.id === input.sectionId)
  if (index < 0) throw Error('clone_unknown_section')
  const section = sections[index],
    memory = new SupabaseMemoryStore(db),
    ledger = new SupabaseBudgetLedger(db),
    edit = await memory.promptEdit(measuredReferenceAnalyst.name),
    callerKey = 'clone:' + job.id + ':analyse:' + section.id + suffix
  const answer = await store.run(
    'analyse:' + section.id + suffix,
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
            48000,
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
          callerKey,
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
                timeoutMs: 180000
              }
            )
        }
      )
      if (!result.ok) throw Error('clone_analyst_unresolved:' + result.code)
      if (result.provider !== 'gemini')
        throw Error('clone_analyst_requires_gemini')
      return bindMeasuredAnalysis(result.output, section).analysis
    },
    () => recoverMeasuredAnalysis(db, job, section, callerKey)
  )
  return { output: validateMeasuredAnalysis(answer, section) }
}
