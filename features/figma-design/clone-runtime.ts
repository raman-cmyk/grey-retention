import 'server-only'
import {
  cloneExportCommand,
  checkNativeCloneExport
} from './clone-export-runtime'
import {
  cloneSourceStateCommand,
  readCloneSourceState
} from './clone-source-state'
import {
  cloneAssetRecheckCommand,
  recheckCloneAssets
} from './clone-asset-recheck'
import { cloneReviewCommands, runCloneReview } from './clone-review-runtime'
import {
  cloneGlyphEvidenceCommand,
  recordCloneGlyphEvidence
} from './clone-glyph-evidence'
import { z } from 'zod'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import { runAgent } from '@/features/agents/runtime'
import {
  SupabaseMemoryStore,
  SupabaseRunLog
} from '@/features/agents/supabase-stores'
import { SupabaseBudgetLedger } from '@/features/ai/budget-ledger'
import { cloneDesignProvider } from './clone-design-provider'
import { runAi } from '@/features/ai/run'
import { aiAvailability } from '@/features/ai/setup'
import { workerBrandContext } from './prepare'
import { figmaTable, figmaJobSchema } from './jobs'
import {
  measuredReferenceAnalyst,
  measuredReferenceBatchAnalyst,
  validateMeasuredAnalysis,
  bindMeasuredAnalysis,
  type MeasuredAnalysisInput
} from './clone-reference-analysis'
import { measuredReferenceAnalysisSchema } from './clone-reference-analysis-schema'
import { CloneStageStore, readCloneRuntime } from './clone-stage-store'
import {
  latestSectionAnalysis,
  storedMeasurementsSchema,
  hydrated,
  latestCloneMeasurements
} from './clone-runtime-source'
import {
  clonePlanningCommands,
  runClonePlanning
} from './clone-planning-runtime'
import {
  recoverMeasuredAnalysis,
  recordedMeasuredAnalysis
} from './clone-analysis-recovery'
import {
  nativeCloneEvidenceCommand,
  recordNativeCloneEvidence
} from './clone-native-evidence'

import {
  cloneAnalysisScopes,
  mergeCloneAnalyses
} from './clone-analysis-batches'
import {
  segmentCloneObjects,
  recordRefinedCloneObjects
} from './clone-object-runtime'
import { cloneObjectMasksSchema } from './clone-object-segmenter'
import { prepareCloneSourceSection } from './clone-source-runtime'
const command = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('prepare-source'),
    job: z.uuid(),
    lease: z.uuid(),
    sectionId: z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/),
    revision: z.int().min(1).max(3)
  }),
  z.strictObject({
    action: z.literal('refine-objects'),
    job: z.uuid(),
    lease: z.uuid(),
    sectionId: z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/),
    proposalRound: z.int().min(0).max(2),
    output: cloneObjectMasksSchema
  }),
  z.strictObject({
    action: z.literal('segment-objects'),
    job: z.uuid(),
    lease: z.uuid(),
    sectionId: z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/),
    round: z.int().min(0).max(2)
  }),
  z.strictObject({
    action: z.literal('assemble-analysis'),
    job: z.uuid(),
    lease: z.uuid(),
    sectionId: z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/)
  }),
  nativeCloneEvidenceCommand,
  cloneGlyphEvidenceCommand,
  cloneAssetRecheckCommand,
  cloneSourceStateCommand,
  cloneExportCommand,
  ...cloneReviewCommands,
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
    sectionId: z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/),
    repairRound: z.int().min(0).max(3).default(0),
    batch: z.int().min(0).max(60).optional()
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
  if (input.action === 'source-state')
    return readCloneSourceState(db, job, store)
  if (input.action === 'check-export')
    return checkNativeCloneExport(db, job, store, input)
  if (input.action === 'refresh-assets')
    return recheckCloneAssets(db, job, store, input)
  if (input.action === 'glyph-evidence')
    return recordCloneGlyphEvidence(db, job, store, input)
  if (
    input.action === 'review-section' ||
    input.action === 'review-whole' ||
    input.action === 'flag-review'
  )
    return runCloneReview(db, job, store, input)
  if (input.action === 'native-result')
    return recordNativeCloneEvidence(db, job, store, input)
  if (input.action === 'prepare-source')
    return prepareCloneSourceSection(
      db,
      job,
      store,
      input.sectionId,
      input.revision
    )
  if (
    input.action === 'font-inventory' ||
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
  const provider = cloneDesignProvider(job.request)
  if (
    !aiAvailability('plan', { ...process.env, AI_V2_PROVIDER: provider }).live
  )
    throw Error('clone_' + provider + '_runtime_unavailable')
  const { data, suffix, revision } = await latestCloneMeasurements(store),
    sections = await hydrated(job, data),
    index = sections.findIndex((s) => s.id === input.sectionId)
  if (index < 0) throw Error('clone_unknown_section')
  const section = sections[index]
  if (input.action === 'segment-objects')
    return segmentCloneObjects(db, job, store, section, suffix, input.round)
  if (input.action === 'refine-objects')
    return recordRefinedCloneObjects(
      db,
      job,
      store,
      section,
      suffix,
      input.proposalRound,
      input.output
    )
  if (input.action === 'assemble-analysis') {
    const scopes = cloneAnalysisScopes(section)
    const batches = await Promise.all(
      scopes.map((_, i) =>
        latestSectionAnalysis(store, section.id, suffix + ':batch:' + i)
      )
    )
    const merged = mergeCloneAnalyses(section, batches)
    const answer = await store.run(
      'analyse:' + section.id + suffix + ':batched',
      { measurement: section.measurement, batches },
      measuredReferenceAnalysisSchema,
      async () => merged.analysis
    )
    return { output: validateMeasuredAnalysis(answer, section) }
  }
  const scopeIds =
    input.batch === undefined
      ? undefined
      : cloneAnalysisScopes(section)[input.batch]
  if (input.batch !== undefined && !scopeIds)
    throw Error('clone_analysis_unknown_batch')
  const definition = scopeIds
    ? measuredReferenceBatchAnalyst
    : measuredReferenceAnalyst
  const memory = new SupabaseMemoryStore(db),
    ledger = new SupabaseBudgetLedger(db),
    edit = await memory.promptEdit(definition.name),
    baseKey =
      'analyse:' +
      section.id +
      suffix +
      (scopeIds ? ':batch:' + input.batch : ''),
    stageKey =
      baseKey + (input.repairRound ? ':repair:' + input.repairRound : ''),
    callerKey = 'clone:' + job.id + ':' + stageKey,
    baseInput = {
      version: definition.version,
      measurement: section.measurement,
      promptEdit: edit
    }
  let correction: MeasuredAnalysisInput['correction']
  if (input.repairRound) {
    const previousKey =
      'clone:' +
      job.id +
      ':' +
      baseKey +
      (input.repairRound > 1 ? ':repair:' + (input.repairRound - 1) : '')
    const previous = await recordedMeasuredAnalysis(
      db,
      job,
      section,
      previousKey,
      false,
      definition
    )
    if (!previous) throw Error('clone_semantic_repair_requires_known_answer')
    let problems: string[]
    try {
      problems = bindMeasuredAnalysis(previous, section, scopeIds).reasons
    } catch (error) {
      problems = [
        error instanceof Error ? error.message : 'clone_analysis_invalid'
      ]
    }
    if (!problems.length)
      throw Error('clone_semantic_repair_requires_failed_analysis')
    correction = { previous, problems }
  }
  const stageInput = { ...baseInput, ...(correction ? { correction } : {}) }
  const answer = await store.run(
    stageKey,
    stageInput,
    measuredReferenceAnalysisSchema,
    async () => {
      for (let n = correction ? -1 : revision - 1; n >= 0; n--) {
        const previous = await store.matching(
          'analyse:' +
            section.id +
            (n ? ':' + n : '') +
            (scopeIds ? ':batch:' + input.batch : ''),
          stageInput,
          measuredReferenceAnalysisSchema
        )
        if (previous)
          return validateMeasuredAnalysis(previous, section, scopeIds).analysis
      }
      const result = await runAgent(
        {
          ...definition,
          maxOutputTokens: Math.min(
            48000,
            Math.max(
              6000,
              (scopeIds?.length ?? section.measurement.elements.length) * 230
            )
          )
        },
        {
          section_index: section.index,
          section_box: section.box,
          measurement: section.measurement,
          ...(scopeIds ? { focusIds: scopeIds } : {}),
          ...(correction ? { correction } : {}),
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
              key === definition.name ? edit : memory.promptEdit(key)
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
                env: { ...process.env, AI_V2_PROVIDER: provider },
                timeoutMs: 180000
              }
            )
        }
      )
      if (!result.ok) throw Error('clone_analyst_unresolved:' + result.code)
      if (result.provider !== provider)
        throw Error('clone_analyst_provider_mismatch')
      return bindMeasuredAnalysis(result.output, section, scopeIds).analysis
    },
    () =>
      recoverMeasuredAnalysis(db, job, section, callerKey, definition, scopeIds)
  )
  if (
    input.repairRound &&
    !(await store.matching(baseKey, baseInput, measuredReferenceAnalysisSchema))
  ) {
    // A strictly validated corrective answer completes the original pending analysis; its own paid call has a separate receipt.
    await store.run(
      baseKey,
      baseInput,
      measuredReferenceAnalysisSchema,
      async () => answer,
      async () => answer
    )
  }
  return { output: validateMeasuredAnalysis(answer, section, scopeIds) }
}
