import 'server-only'
import type { z } from 'zod'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import { readCloneRuntime } from './clone-stage-store'
import { originalFor } from './clone-runtime-source'
import { imageDigest } from './clone-quality'
import { runAgent } from '@/features/agents/runtime'
import {
  SupabaseMemoryStore,
  SupabaseRunLog
} from '@/features/agents/supabase-stores'
import { SupabaseBudgetLedger } from '@/features/ai/budget-ledger'
import { cloneDesignProvider } from './clone-design-provider'
import { runAi } from '@/features/ai/run'
import type { FigmaJob } from './jobs'
import type { CloneStageStore } from './clone-stage-store'
import {
  measureCloneObjectMasks,
  cloneObjectCompleteness
} from './clone-object-masks'
import type { MeasuredReferenceSection } from './clone-measure-reference'
import {
  cloneObjectSegmenter,
  cloneObjectMasksSchema
} from './clone-object-segmenter'
/** The local graph cut cannot certify itself. Recheck masks against the leased source and the recorded proposal. */
export async function recordRefinedCloneObjects(
  db: SupabaseClient<Database>,
  job: FigmaJob,
  store: CloneStageStore,
  section: MeasuredReferenceSection,
  suffix: string,
  proposalRound: number,
  raw: unknown
) {
  const output = cloneObjectMasksSchema.parse(raw),
    proposal = await store.read(
      'objects:' + section.id + suffix + ':' + proposalRound,
      cloneObjectMasksSchema
    ),
    config = await readCloneRuntime(db, job.tenant_id),
    expected =
      config?.references[imageDigest(originalFor(job).source)]?.productCounts?.[
        section.id
      ]
  if (
    expected === undefined ||
    output.objects.length !== expected ||
    output.objects.length !== proposal.objects.length
  )
    throw Error('clone_object_refinement_count_changed')
  for (const [i, o] of output.objects.entries()) {
    const p = proposal.objects[i]
    if (
      o.label !== p.label ||
      o.paint_order !== p.paint_order ||
      typeof o.mask !== 'string'
    )
      throw Error('clone_object_refinement_identity_changed')
    const [y, x, b, r] = p.box_2d,
      [yy, xx, bb, rr] = o.box_2d
    if (
      ((y - yy) * section.measurement.height) / 1000 > 25 ||
      ((x - xx) * section.measurement.width) / 1000 > 25 ||
      ((bb - b) * section.measurement.height) / 1000 > 25 ||
      ((rr - r) * section.measurement.width) / 1000 > 25
    )
      throw Error('clone_object_refinement_outside_search_region')
  }
  const measured = await measureCloneObjectMasks(section.png, output)
  measured.problems.push(
    ...cloneObjectCompleteness(
      proposal,
      measured.objects,
      section.measurement.width,
      section.measurement.height
    )
  )
  if (measured.problems.length || measured.objects.length !== expected)
    throw Error('clone_object_refinement_unverified')
  await store.run(
    'objects-refined:' + section.id + suffix,
    { proposalRound, output, sourceDigest: measured.sourceDigest },
    cloneObjectMasksSchema,
    async () => output
  )
  return {
    stored: true,
    measurement: {
      ...measured,
      objects: measured.objects.map(({ mask, ...object }) => {
        void mask
        return object
      })
    }
  }
}
export async function segmentCloneObjects(
  db: SupabaseClient<Database>,
  job: FigmaJob,
  store: CloneStageStore,
  section: MeasuredReferenceSection,
  suffix: string,
  round: number
) {
  const provider = cloneDesignProvider(job.request),
    config = await readCloneRuntime(db, job.tenant_id),
    expectedCount =
      config?.references[imageDigest(originalFor(job).source)]?.productCounts?.[
        section.id
      ] ?? null
  let correction:
    | {
        objects: Omit<
          z.infer<typeof cloneObjectMasksSchema>['objects'][number],
          'mask'
        >[]
        problems: string[]
      }
    | undefined
  if (round) {
    const previousKey = 'objects:' + section.id + suffix + ':' + (round - 1)
    let previous
    try {
      previous = await store.read(previousKey, cloneObjectMasksSchema)
    } catch (error) {
      if (
        !(error instanceof Error) ||
        !error.message.startsWith('clone_prerequisite_incomplete:')
      )
        throw error
      const known = await db
        .from('agent_runs')
        .select('detail,verdict,provider')
        .eq('tenant_id', job.tenant_id)
        .eq('agent', cloneObjectSegmenter.name)
        .eq('caller_key', 'clone:' + job.id + ':' + previousKey)
        .limit(2)
      if (
        known.error ||
        known.data?.length !== 1 ||
        known.data[0].verdict !== 'invalid_output' ||
        known.data[0].provider !== provider ||
        !known.data[0].detail?.includes('mask: too_small')
      )
        throw Error('clone_segmentation_previous_outcome_unknown')
      correction = {
        objects: [],
        problems: [
          'The prior known answer returned empty masks. Return actual normalized polygon vertices rather than base64 placeholders.'
        ]
      }
    }
    if (previous) {
      const measured = await measureCloneObjectMasks(section.png, previous)
      const problems = [
        ...measured.problems,
        ...(expectedCount !== null && measured.objects.length !== expectedCount
          ? ['Audited source product count differs']
          : [])
      ]
      if (!problems.length)
        throw Error('clone_segmentation_repair_requires_failed_mask')
      correction = {
        objects: previous.objects.map(({ mask, ...object }) => {
          void mask
          return object
        }),
        problems
      }
    }
  }
  const memory = new SupabaseMemoryStore(db),
    edit = await memory.promptEdit(cloneObjectSegmenter.name),
    key = 'objects:' + section.id + suffix + ':' + round,
    callerKey = 'clone:' + job.id + ':' + key
  const output = await store.run(
    key,
    {
      version: cloneObjectSegmenter.version,
      measurement: section.measurement,
      expectedCount,
      correction: correction ?? null,
      promptEdit: edit
    },
    cloneObjectMasksSchema,
    async () => {
      const result = await runAgent(
        cloneObjectSegmenter,
        {
          sectionId: section.id,
          expectedCount,
          ...(correction ? { correction } : {}),
          image: {
            mediaType: 'image/png',
            base64: section.png.toString('base64')
          }
        },
        {
          tenantId: job.tenant_id,
          industry: null,
          callerKey,
          memory: {
            rulesFor: (i) => memory.rulesFor(i),
            brandBook: (id) => memory.brandBook(id),
            promptEdit: async (name) =>
              name === cloneObjectSegmenter.name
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
                env: { ...process.env, AI_V2_PROVIDER: provider },
                timeoutMs: 180000
              }
            )
        }
      )
      if (!result.ok)
        throw Error('clone_segmentation_unresolved:' + result.code)
      if (result.provider !== provider)
        throw Error('clone_segmentation_provider_mismatch')
      return result.output
    },
    async () => {
      const r = await db
        .from('agent_runs')
        .select('output')
        .eq('tenant_id', job.tenant_id)
        .eq('agent', cloneObjectSegmenter.name)
        .eq('version', cloneObjectSegmenter.version)
        .eq('provider', provider)
        .eq('verdict', 'ok')
        .eq('caller_key', callerKey)
        .limit(2)
      if (r.error) throw Error('clone_recorded_segmentation_unavailable')
      return r.data?.length === 1
        ? cloneObjectMasksSchema.parse(r.data[0].output)
        : null
    }
  )
  const measured = await measureCloneObjectMasks(section.png, output)
  if (expectedCount !== null && measured.objects.length !== expectedCount)
    measured.problems.push(
      'Audited source product count differs: expected ' +
        expectedCount +
        ', measured ' +
        measured.objects.length
    )
  return {
    output,
    measurement: {
      ...measured,
      objects: measured.objects.map(({ mask, ...object }) => {
        void mask
        return object
      })
    }
  }
}
