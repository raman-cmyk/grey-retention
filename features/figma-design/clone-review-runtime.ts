import 'server-only'
import { estimateCloneAgent } from './clone-agent-estimate'
import { ensureCloneDesignBudget } from './clone-design-budget'
import sharp from 'sharp'
import { z } from 'zod'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import { runAgent, type AgentDefinition } from '@/features/agents/runtime'
import {
  SupabaseMemoryStore,
  SupabaseRunLog
} from '@/features/agents/supabase-stores'
import { SupabaseBudgetLedger } from '@/features/ai/budget-ledger'
import { runAi } from '@/features/ai/run'
import type { FigmaJob } from './jobs'
import type { CloneStageStore } from './clone-stage-store'
import { recoverCloneAgent } from './clone-agent-recovery'
import {
  measureNativeCloneSection,
  readClonePrivateImage
} from './clone-native-metrics'
import { cloneVisualReviewer, cloneWholeReviewer } from './clone-review-agents'
import {
  sectionMetricsSchema,
  sectionReviewSchema,
  wholeReviewSchema,
  sectionQuality,
  assertQualityCoverage,
  imageDigest
} from './clone-quality'
import { cloneGateReportSchema } from './clone-gate-report'
import { nativeCloneEvidenceSchema } from './clone-native-evidence'
import { originalFor } from './clone-runtime-source'
import { referenceRegions, sliceReference } from './clone-images'
import { cloneSectionUniqueness } from './clone-section-uniqueness'
import { runClonePlanning } from './clone-planning-runtime'
import { flagMeasuredClone } from './clone-flag'
const identity = {
  job: z.uuid(),
  lease: z.uuid(),
  round: z.int().min(0).max(3),
  mapRound: z.int().min(0).max(3),
  copyRound: z.int().min(0).max(3)
}
export const cloneReviewCommands = [
  z.strictObject({
    action: z.literal('review-section'),
    ...identity,
    sectionId: z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/)
  }),
  z.strictObject({ action: z.literal('review-whole'), ...identity }),
  z.strictObject({ action: z.literal('flag-review'), ...identity })
] as const
const command = z.discriminatedUnion('action', cloneReviewCommands)
export const cloneSectionReviewEvidenceSchema = z.strictObject({
  metrics: sectionMetricsSchema,
  review: sectionReviewSchema,
  problems: cloneGateReportSchema,
  quality: z.object({
    sectionId: z.string(),
    pass: z.boolean(),
    reasons: z.array(z.string())
  })
})
const image = (bytes: Buffer) => ({
  mediaType: 'image/png' as const,
  base64: bytes.toString('base64')
})
/** A fixed independent-family review route; neither prompts nor claimed metrics can be supplied by callers. */
export async function runCloneReview(
  db: SupabaseClient<Database>,
  job: FigmaJob,
  store: CloneStageStore,
  raw: unknown
) {
  const input = command.parse(raw),
    memory = new SupabaseMemoryStore(db)
  const ask = async <I, O>(
    key: string,
    definition: AgentDefinition<I, O>,
    data: I
  ) => {
    const edit = await memory.promptEdit(definition.name),
      callerKey = 'clone:' + job.id + ':' + key,
      execute = async () => {
        const result = await runAgent(definition, data, {
          tenantId: job.tenant_id,
          industry: null,
          callerKey,
          memory: {
            rulesFor: (i) => memory.rulesFor(i),
            brandBook: (id) => memory.brandBook(id),
            promptEdit: async (name) =>
              name === definition.name ? edit : memory.promptEdit(name)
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
                env: { ...process.env, AI_V2_PROVIDER: 'openai' },
                openAiVision: true,
                timeoutMs: 180000
              }
            )
        })
        if (!result.ok)
          throw Error('clone_independent_review_unresolved:' + result.code)
        if (result.provider !== 'openai')
          throw Error('clone_independent_family_required')
        return result.output
      }
    const saved = await store.matching(
      key,
      { version: definition.version, promptEdit: edit, data },
      definition.output
    )
    if (saved) return saved
    const estimate = await estimateCloneAgent(
        definition,
        data,
        {
          tenantId: job.tenant_id,
          industry: null,
          callerKey: 'clone-review-preflight',
          memory
        },
        'openai'
      ),
      budget = await ensureCloneDesignBudget(db, job, estimate.estimateMicro)
    void budget
    return store.run(
      key,
      { version: definition.version, promptEdit: edit, data },
      definition.output,
      execute,
      () => recoverCloneAgent(db, job, definition, callerKey, 'openai', execute)
    )
  }
  if (input.action === 'review-section') {
    const actual = await measureNativeCloneSection(db, job, store, input),
      data = {
        sectionId: input.sectionId,
        images: [
          image(actual.reference),
          image(actual.render),
          image(actual.comparison.sideBySide),
          image(actual.comparison.heatmap)
        ] as [
          { mediaType: 'image/png'; base64: string },
          { mediaType: 'image/png'; base64: string },
          { mediaType: 'image/png'; base64: string },
          { mediaType: 'image/png'; base64: string }
        ],
        metrics: actual.metrics,
        distinctiveDetails: actual.proof.distinctiveDetails,
        gaps: actual.problems.map((p) => p.gate + ': ' + p.reason)
      },
      review = await ask(
        'review:' + input.round + ':' + input.sectionId,
        cloneVisualReviewer,
        data
      )
    if (
      review.sectionId !== input.sectionId ||
      review.details.length !== data.distinctiveDetails.length ||
      data.distinctiveDetails.some(
        (d) => review.details.filter((r) => r.detail === d).length !== 1
      )
    )
      throw Error('clone_review_detail_coverage')
    const output = cloneSectionReviewEvidenceSchema.parse({
      metrics: actual.metrics,
      review,
      problems: actual.problems.map((p) => ({
        gate: p.gate,
        sectionIds: [input.sectionId],
        elementIds: p.elementIds,
        reason: p.reason,
        step: p.step
      })),
      quality: sectionQuality(actual.metrics, review)
    })
    await store.run(
      'section-review:' + input.round + ':' + input.sectionId,
      {
        nativeDigest: actual.metrics.renderDigest,
        referenceDigest: actual.metrics.referenceDigest,
        output
      },
      cloneSectionReviewEvidenceSchema,
      async () => output
    )
    return {
      sectionId: input.sectionId,
      pass: output.quality.pass,
      reasons: output.quality.reasons,
      problems: output.problems
    }
  }
  const source = originalFor(job),
    regions = referenceRegions(source.blueprint),
    sectionIds = regions.regions.map((r) => r.sectionId),
    sections = await Promise.all(
      sectionIds.map((id) =>
        store.read(
          'section-review:' + input.round + ':' + id,
          cloneSectionReviewEvidenceSchema
        )
      )
    ),
    evidence = await store.read(
      'native-evidence:' + input.round,
      nativeCloneEvidenceSchema
    ),
    native = await readClonePrivateImage(
      db,
      job,
      evidence.desktopPath,
      evidence.nativeDigest
    )
  if (input.action === 'flag-review') {
    const quality = await store.read(
      'quality:' + input.round,
      z.object({
        pass: z.boolean(),
        sections: z.array(
          z.object({
            sectionId: z.string(),
            pass: z.boolean(),
            reasons: z.array(z.string())
          })
        ),
        whole: wholeReviewSchema,
        codeProblems: z.array(
          z.object({ sectionIds: z.array(z.string()), reason: z.string() })
        )
      })
    )
    if (quality.pass) throw Error('clone_flag_requires_failed_gate')
    const failures = sections.flatMap((s, i) => [
      ...s.problems.map((p) => ({
        ...p,
        step: p.step === 'BUILDER' ? ('DESIGNER' as const) : p.step,
        sectionIndex: i
      })),
      ...quality.sections
        .filter((q) => q.sectionId === sectionIds[i])
        .flatMap((q) =>
          q.reasons.map((reason) => ({
            gate: 'G8',
            sectionIndex: i,
            elementIds: [] as string[],
            reason,
            step: 'DESIGNER' as const
          }))
        ),
      ...quality.whole.issues
        .filter(
          (issue) =>
            issue.sectionId === sectionIds[i] && issue.severity !== 'minor'
        )
        .map((issue) => ({
          gate: 'G8',
          sectionIndex: i,
          elementIds: [] as string[],
          reason: issue.issue,
          step: 'DESIGNER' as const
        })),
      ...quality.codeProblems
        .filter((p) => p.sectionIds.includes(sectionIds[i]))
        .map((p) => ({
          gate: 'G7',
          sectionIndex: i,
          elementIds: [] as string[],
          reason: p.reason,
          step: 'DESIGNER' as const
        }))
    ])
    if (!failures.length)
      failures.push({
        gate: 'G8',
        sectionIndex: 0,
        elementIds: [],
        reason: 'Whole-email review did not accept this as the same design',
        step: 'DESIGNER'
      })
    return flagMeasuredClone(
      db,
      job,
      failures,
      sectionIds.map((id, index) => ({ id, index }))
    )
  }
  // Recheck current catalog/offer gates using an already completed construction stage; no new Designer call is allowed here.
  await store.read(
    'native-proof:' +
      input.mapRound +
      ':' +
      input.copyRound +
      ':' +
      sectionIds[0],
    z.unknown()
  )
  await runClonePlanning(db, job, store, {
    action: 'design',
    job: job.id,
    lease: job.lease_token,
    mapRound: input.mapRound,
    round: input.copyRound,
    sectionId: sectionIds[0]
  })
  const overview = await Promise.all(
      [source.source, native].map((p) =>
        sharp(p).resize({ width: 300 }).png().toBuffer()
      )
    ),
    whole = await ask('whole:' + input.round, cloneWholeReviewer, {
      sectionIds,
      images: [
        ...overview.map(image),
        image(await sharp(source.source).png().toBuffer()),
        image(native)
      ]
    })
  if (whole.issues.some((i) => !sectionIds.includes(i.sectionId)))
    throw Error('clone_whole_review_unknown_section')
  const originals = await sliceReference(source.source, source.blueprint),
    actualSections = await sliceReference(native, source.blueprint),
    uniqueness = await cloneSectionUniqueness(
      originals.map((s, i) => ({
        id: s.sectionId,
        reference: s.png,
        native: actualSections[i].png
      }))
    )
  const quality = assertQualityCoverage(
      sectionIds,
      sections.map((s) => s.metrics),
      sections.map((s) => s.review),
      whole
    ),
    schema = z.object({
      pass: z.boolean(),
      sections: z.array(
        z.object({
          sectionId: z.string(),
          pass: z.boolean(),
          reasons: z.array(z.string())
        })
      ),
      whole: wholeReviewSchema,
      codeProblems: z.array(
        z.object({ sectionIds: z.array(z.string()), reason: z.string() })
      )
    }),
    output = schema.parse({
      ...quality,
      pass: quality.pass && !uniqueness.length,
      codeProblems: uniqueness
    })
  await store.run(
    'quality:' + input.round,
    {
      sourceDigest: imageDigest(source.source),
      nativeDigest: evidence.nativeDigest,
      sections,
      whole
    },
    schema,
    async () => output
  )
  return output
}
