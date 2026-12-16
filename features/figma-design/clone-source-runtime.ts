import 'server-only'
import { z } from 'zod'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import { runAgent } from '@/features/agents/runtime'
import {
  SupabaseMemoryStore,
  SupabaseRunLog
} from '@/features/agents/supabase-stores'
import { runAi } from '@/features/ai/run'
import { SupabaseBudgetLedger } from '@/features/ai/budget-ledger'
import { type CloneStageStore, readCloneRuntime } from './clone-stage-store'
import type { FigmaJob } from './jobs'
import {
  storedMeasurementsSchema,
  hydrated,
  latestSectionAnalysis,
  originalFor
} from './clone-runtime-source'
import { detectedSectionSchema } from './clone-detection'
import { measuredReferenceAnalysisSchema } from './clone-reference-analysis-schema'
import { cloneObjectMasksSchema } from './clone-object-segmenter'
import { measureCloneObjectMasks } from './clone-object-masks'
import { recoverCloneSourcePixels } from './clone-source-pixels'
import {
  rebindCloneSource,
  inheritedCloneFragment
} from './clone-source-rebind'
import { imageDigest } from './clone-quality'
import {
  measuredReferenceBatchAnalyst,
  bindMeasuredAnalysis
} from './clone-reference-analysis'
import { recordedMeasuredAnalysis } from './clone-analysis-recovery'
export const preparedCloneSourceSchema = z.strictObject({
  measurement: detectedSectionSchema,
  analysis: measuredReferenceAnalysisSchema,
  status: z.literal('analysed'),
  reasons: z.array(z.string()),
  replaced: z.array(
    z.strictObject({ id: z.string(), owners: z.array(z.string()) })
  ),
  resolvedMisses: z.array(z.string())
})
/** Paid labels run only for genuinely new ambiguous fragments. All coordinates and masks are rederived from the original source. */
export async function prepareCloneSourceSection(
  db: SupabaseClient<Database>,
  job: FigmaJob,
  store: CloneStageStore,
  sectionId: string,
  revision: number
) {
  const previous = await store.read(
      revision === 1 ? 'measure' : 'measure:' + (revision - 1),
      storedMeasurementsSchema
    ),
    current = await store.read('measure:' + revision, storedMeasurementsSchema),
    old = (await hydrated(job, previous)).find((s) => s.id === sectionId),
    next = (await hydrated(job, current)).find((s) => s.id === sectionId),
    suffix = ':' + revision,
    oldSuffix = revision > 1 ? ':' + (revision - 1) : ''
  if (!old || !next) throw Error('clone_unknown_section')
  const prior = await latestSectionAnalysis(store, sectionId, oldSuffix),
    config = await readCloneRuntime(db, job.tenant_id),
    count =
      config?.references[imageDigest(originalFor(job).source)]?.productCounts?.[
        sectionId
      ]
  if (count === undefined) throw Error('clone_source_product_inventory_missing')
  const rawObjects = count
      ? await store.read(
          'objects-refined:' + sectionId + oldSuffix,
          cloneObjectMasksSchema
        )
      : { objects: [], unresolved: [] },
    verified = await measureCloneObjectMasks(next.png, rawObjects)
  if (verified.problems.length || verified.objects.length !== count)
    throw Error('clone_source_objects_unverified')
  let recovered = await recoverCloneSourcePixels(next, prior, verified.objects)
  const focus = recovered.measurement.elements
    .filter((m) => {
      if (
        prior.elements.some((e) => e.id === m.id) ||
        m.physical_owners?.length
      )
        return false
      if (m.split_from) return !inheritedCloneFragment(m, prior)
      if (!m.words.length) return false
      const miss =
        prior.missed.find((e) => e.temp_id === m.recovery_of) ||
        prior.missed.find(
          (e) =>
            Math.abs(
              e.bbox.x + e.bbox.width / 2 - m.bbox.x - m.bbox.width / 2
            ) < 24 &&
            Math.abs(
              e.bbox.y + e.bbox.height / 2 - m.bbox.y - m.bbox.height / 2
            ) < 24
        )
      return (
        !miss || !prior.elements.some((e) => e.role === miss.role && e.text)
      )
    })
    .map((e) => e.id)
  const patches = []
  for (let offset = 0; offset < focus.length; offset += 20) {
    const ids = focus.slice(offset, offset + 20),
      memory = new SupabaseMemoryStore(db),
      edit = await memory.promptEdit(measuredReferenceBatchAnalyst.name),
      key = 'source-labels:' + sectionId + suffix + ':' + offset,
      callerKey = 'clone:' + job.id + ':' + key
    const raw = await store.run(
      key,
      { measurement: recovered.measurement, focus: ids, promptEdit: edit },
      measuredReferenceAnalysisSchema,
      async () => {
        const result = await runAgent(
          measuredReferenceBatchAnalyst,
          {
            section_index: next.index,
            section_box: next.box,
            measurement: recovered.measurement,
            focusIds: ids,
            images: [
              { mediaType: 'image/png', base64: next.png.toString('base64') }
            ]
          },
          {
            tenantId: job.tenant_id,
            industry: null,
            callerKey,
            memory: {
              rulesFor: (i) => memory.rulesFor(i),
              brandBook: (id) => memory.brandBook(id),
              promptEdit: async (name) =>
                name === measuredReferenceBatchAnalyst.name
                  ? edit
                  : memory.promptEdit(name)
            },
            log: new SupabaseRunLog(db),
            ai: (call) =>
              runAi(
                {
                  ...call,
                  budgetGroup: { kind: 'reference-email', id: job.consumer_id }
                },
                {
                  ledger: new SupabaseBudgetLedger(db),
                  env: { ...process.env, AI_V2_PROVIDER: 'gemini' },
                  timeoutMs: 180000
                }
              )
          }
        )
        if (!result.ok)
          throw Error('clone_source_labels_unresolved:' + result.code)
        if (result.provider !== 'gemini')
          throw Error('clone_source_labels_require_gemini')
        return result.output
      },
      () =>
        recordedMeasuredAnalysis(
          db,
          job,
          recovered,
          callerKey,
          false,
          measuredReferenceBatchAnalyst
        )
    )
    const partial = bindMeasuredAnalysis(raw, recovered, ids)
    if (partial.analysis.confidence < 0.7)
      throw Error('clone_source_labels_low_confidence')
    patches.push(...partial.analysis.elements)
  }
  if (patches.length)
    recovered = await recoverCloneSourcePixels(
      recovered,
      { ...prior, elements: [...prior.elements, ...patches] },
      verified.objects
    )
  const rebound = rebindCloneSource(
    old,
    recovered,
    prior,
    verified.objects,
    patches
  )
  if (rebound.status !== 'analysed')
    return { status: rebound.status, reasons: rebound.reasons }
  const output = preparedCloneSourceSchema.parse({
    measurement: rebound.section.measurement,
    analysis: rebound.analysis,
    status: 'analysed',
    reasons: [],
    replaced: rebound.replaced,
    resolvedMisses: rebound.resolvedMisses
  })
  await store.run(
    'source-ready:' + sectionId + suffix,
    {
      version: '2026-12-17.1',
      sourceDigest: next.measurement.source_digest,
      output
    },
    preparedCloneSourceSchema,
    async () => output
  )
  return {
    status: 'analysed',
    reasons: [],
    newLabels: focus.length,
    elements: output.measurement.elements.length
  }
}
