import 'server-only'
import { createHash } from 'node:crypto'
import {
  runAgent,
  type AgentDefinition,
  type AiCall,
  type RunLog
} from '@/features/agents/runtime'
import type { MemoryStore } from '@/features/agents/memory'
import type { AiImage } from '@/lib/providers/contracts'
import {
  estimateV9Call,
  sonnetV9Policy,
  type V9ExecutionPolicy
} from './budget'
import { V9CompileError } from './compile'
import { referenceDesignBudgetGroup } from '../budget'
import {
  mapAnswer,
  sectionAnswer,
  type V9Art,
  type V9Build,
  type V9Map,
  type V9Photos,
  type V9Review,
  type V9Section
} from './contracts'
import {
  v9ArtAgent,
  v9BuildAgent,
  v9ImageCheckAgent,
  v9MapAgent,
  v9PhotosAgent,
  v9ProofAgent,
  v9ReviewAgent,
  v9SectionAgent,
  type V9PromptInput
} from './prompts'
import { checkV9Inputs, type V9Brand, type V9Task } from './preflight'
import {
  checkV9ProductAssignments,
  checkV9SceneRequests
} from './product-assignments'
import { v9ProductAuditIssues } from './product-html'
import { boundedV9ReferenceEvidence } from './reference-evidence'

export type V9Reference = {
  digest: string
  reference_type: 'html' | 'image'
  canvas_width_px: number
  total_height_px: number
  capture_scale: number
  evidence: object
  images: AiImage[]
}

type V9PictureEvidence = { evidence: object; images: AiImage[] }
type V9BuildEvidence = V9PictureEvidence & {
  checks_pass: boolean
  product_issues?: string[]
}
type V9ProofEvidence = V9PictureEvidence & {
  similarity: number
  matches: boolean
}
type V9Asset = { image: AiImage; reviewImage?: AiImage; evidence: object }
type V9ImageRequest = V9Art['images'][number]

export interface V9Receipts {
  /** Atomic claim. A previous interrupted attempt must return started. */
  begin(
    key: string,
    digest: string,
    input: V9PromptInput
  ): Promise<
    | { state: 'claimed' | 'started' | 'invalid' }
    | { state: 'complete'; output: unknown }
    | { state: 'blocked'; reason: string }
  >
  finish(
    key: string,
    output:
      | { state: 'complete'; output: unknown; runId: string }
      | { state: 'invalid'; runId: string }
      | { state: 'blocked'; reason: string; runId: string }
  ): Promise<void>
}

export type V9ProvenMap = { map: V9Map; sections: V9Section[] }
export type V9Backend = {
  receipts: V9Receipts
  readProvenMap(referenceKey: string): Promise<V9ProvenMap | null>
  saveProvenMap(referenceKey: string, proven: V9ProvenMap): Promise<void>
  cut(section: V9Map['sections'][number]): Promise<V9PictureEvidence>
  prove(
    section: V9Section,
    measuredTypography?: boolean
  ): Promise<V9ProofEvidence>
  generate(
    input: V9ImageRequest,
    previous?: V9Asset,
    retry?: string,
    finishingMicro?: number
  ): Promise<V9Asset>
  fallback(
    input: V9ImageRequest,
    assignments: V9Photos
  ): Promise<V9Asset | null>
  assets(
    proven: V9ProvenMap,
    assignments: V9Photos,
    generated: ReadonlyMap<string, V9Asset>
  ): Promise<object>
  render(
    build: V9Build,
    proven: V9ProvenMap,
    assetMap: object
  ): Promise<V9BuildEvidence>
  repairAssets(review: V9Review, assetMap: object): Promise<object>
}

type V9AiCall = (
  call: Parameters<AiCall>[0],
  finishingMicro?: number
) => ReturnType<AiCall>

export type V9Context = {
  tenant: string
  design: string
  revision: number
  ai: V9AiCall
  preparationAi: V9AiCall
  log: RunLog
  memory: MemoryStore
  backend: V9Backend
  referenceEvidence?: 'bounded' | 'legacy'
  executionPolicy?: V9ExecutionPolicy
}

const guardedLimits: Readonly<Record<string, number>> = {
  [v9MapAgent.name]: 8192,
  [v9ArtAgent.name]: 8192,
  [v9ImageCheckAgent.name]: 4096,
  [v9ReviewAgent.name]: 10000
}

async function runPrompt<O>(
  def: AgentDefinition<V9PromptInput, O>,
  stageKey: string,
  ctx: V9Context,
  input: V9PromptInput,
  options: {
    reusable?: boolean
    preparation?: boolean
    finishingMicro?: number
  } = {}
) {
  const budgetGroup = referenceDesignBudgetGroup(ctx.design)
  if (!budgetGroup) throw new Error('The design has no valid budget identity.')
  const guarded = !!ctx.executionPolicy
  const preparation =
    options.preparation ||
    ctx.executionPolicy === sonnetV9Policy ||
    (guarded &&
      def.name !== v9BuildAgent.name &&
      def.name !== v9ReviewAgent.name)
  const ai = preparation ? ctx.preparationAi : ctx.ai
  const maxOutputTokens =
    (guarded ? guardedLimits[def.name] : undefined) ?? def.maxOutputTokens
  const fingerprint = createHash('sha256')
    .update(
      JSON.stringify([
        def.name,
        def.version,
        input,
        ...(guarded ? [ctx.executionPolicy, preparation, maxOutputTokens] : [])
      ])
    )
    .digest('hex')
  for (const attempt of [1, 2]) {
    const key = `${ctx.design}:${ctx.revision}:${stageKey}:${attempt}`
    const receipt = await ctx.backend.receipts.begin(key, fingerprint, input)
    if (receipt.state === 'complete') return def.output.parse(receipt.output)
    if (receipt.state === 'started')
      throw new Error(
        `${stageKey} requires a status check before it can run again.`
      )
    if (receipt.state === 'blocked') throw new Error(receipt.reason)
    if (receipt.state === 'invalid') continue
    let settled = false
    const focusedContext =
      ctx.executionPolicy === sonnetV9Policy &&
      (stageKey.startsWith('1B-') || stageKey.startsWith('1C-'))
        ? 'Use the section crop, focused measurements and master map. The uncropped screenshot was used by the master mapper and is not attached here.'
        : undefined
    const result = await runAgent(
      {
        ...def,
        maxOutputTokens,
        ...(focusedContext ? { instructionContext: focusedContext } : {})
      },
      input,
      {
        tenantId: ctx.tenant,
        industry: null,
        callerKey:
          key.length <= 88
            ? key
            : `${ctx.design}:${ctx.revision}:${createHash('sha256').update(key).digest('hex').slice(0, 24)}`,
        memory: options.reusable
          ? {
              rulesFor: async () => [],
              brandBook: async () => null,
              promptEdit: ctx.memory.promptEdit?.bind(ctx.memory)
            }
          : ctx.memory,
        log: ctx.log,
        ai: async (call) => {
          const answer = await ai(
            { ...call, budgetGroup },
            options.finishingMicro
          )
          settled = answer.settled === true
          return answer
        }
      }
    )
    if (result.ok) {
      await ctx.backend.receipts.finish(key, {
        state: 'complete',
        output: result.output,
        runId: result.runId
      })
      return result.output
    }
    if (
      settled &&
      (result.code === 'invalid_output' || result.code === 'incomplete')
    ) {
      await ctx.backend.receipts.finish(key, {
        state: 'invalid',
        runId: result.runId
      })
      continue
    }
    const reason =
      guarded && result.billing === 'unknown'
        ? `${stageKey} needs a status check before another request.`
        : guarded && result.code === 'rejected_request'
          ? `${stageKey} stopped (rejected_request). GROS could not use this saved model request.`
          : `${stageKey} stopped (${result.code}). Its saved status must be checked before another request.`
    await ctx.backend.receipts.finish(key, {
      state: 'blocked',
      reason,
      runId: result.runId
    })
    throw new Error(reason)
  }
  throw new Error(
    `${stageKey} returned invalid JSON or an incomplete answer twice.`
  )
}

function checkedMap(proven: V9ProvenMap, ref: V9Reference, reviewOnly = false) {
  mapAnswer.parse(proven.map)
  if (
    proven.map.canvas_width_px !== ref.canvas_width_px ||
    proven.map.total_height_px !== ref.total_height_px
  )
    throw new Error('The mapped canvas does not match the measured reference.')
  if (proven.sections.length !== proven.map.sections.length)
    throw new Error('The proven map must cover every section.')
  for (const [index, section] of proven.sections.entries()) {
    const expected = proven.map.sections[index]!
    sectionAnswer.parse(section)
    verifySection(section, expected, ref)
    if (!reviewOnly && section.unresolved.length)
      throw new Error(
        `Section ${section.ordinal} still has unresolved reference elements.`
      )
  }
  const slotIds = proven.sections.flatMap((s) =>
    s.image_slots.map((slot) => slot.slot_id)
  )
  if (new Set(slotIds).size !== slotIds.length)
    throw new Error('The proven reference has duplicate image slot ids.')
  const packshotNodes = proven.sections.flatMap((section) =>
    section.image_slots
      .filter((slot) => slot.needs.packshot)
      .map((slot) => slot.node_id)
  )
  if (new Set(packshotNodes).size !== packshotNodes.length)
    throw new Error('Every mapped packshot needs its own verified image node.')

  return proven
}

function verifySection(
  section: V9Section,
  expected: V9Map['sections'][number],
  ref: V9Reference
) {
  if (
    section.ordinal !== expected.ordinal ||
    section.canvas_width_px !== ref.canvas_width_px ||
    Math.abs(section.height_px - (expected.bottom_px - expected.top_px)) > 0.01
  )
    throw new Error(
      `Section ${expected.ordinal} changed its measured canvas or bounds.`
    )
}

function covers(
  expected: readonly (string | number)[],
  values: readonly (string | number)[]
) {
  return (
    expected.length === values.length &&
    new Set(values).size === values.length &&
    values.every((val) => expected.includes(val))
  )
}

/** Runs the v9 prompt sequence against the supplied capture, proof, image and
 * render adapters. Each dispatch has its own durable receipt and design budget. */
export async function runV9Design(
  reference: V9Reference,
  brand: V9Brand,
  task: V9Task,
  ctx: V9Context
): Promise<{
  build: V9Build
  rendered: V9BuildEvidence
  review: V9Review
  passed: boolean
  unprovenSections?: number[]
}> {
  checkV9Inputs(reference, brand, task)
  const bounded = ctx.referenceEvidence !== 'legacy'
  const sonnet = ctx.executionPolicy === sonnetV9Policy
  const preparation = sonnet ? true : undefined
  const referencePackage = {
    ...(bounded ? boundedV9ReferenceEvidence(reference) : reference.evidence),
    reference_type: reference.reference_type,
    canvas_width_px: reference.canvas_width_px,
    total_height_px: reference.total_height_px,
    capture_scale: reference.capture_scale
  }
  const input = (
    work: object,
    promptTask: object,
    extra: AiImage[] = [],
    reusable = false,
    focused?: { top_px?: number; bottom_px?: number }
  ): V9PromptInput => ({
    bundles: {
      reference_package: focused
        ? {
            ...(sonnet && reference.reference_type === 'html'
              ? {
                  reference_type: reference.reference_type,
                  canvas_width_px: reference.canvas_width_px,
                  total_height_px: reference.total_height_px,
                  capture_scale: reference.capture_scale
                }
              : referencePackage),
            focus: {
              ...focused,
              ...(bounded &&
              focused.top_px !== undefined &&
              focused.bottom_px !== undefined
                ? boundedV9ReferenceEvidence(reference, {
                    top_px: focused.top_px,
                    bottom_px: focused.bottom_px
                  })
                : {})
            }
          }
        : referencePackage,
      ...(!reusable ? { brand_package: brand.evidence } : {}),
      work_so_far: work,
      task: reusable
        ? {
            canvas_width_px: reference.canvas_width_px,
            ...promptTask,
            ...(sonnet && focused
              ? {
                  visual_scope:
                    'The images show this section and its proof, if present. Use the master map for the whole email.'
                }
              : {})
          }
        : { ...task, ...promptTask }
    },
    images: [
      ...extra,
      ...(sonnet && focused ? [] : reference.images),
      ...(!reusable ? brand.images : [])
    ]
  })
  const backend = ctx.backend
  const guarded = !!ctx.executionPolicy
  // Verify the known finishing request envelope before mapping. The render
  // adds one picture of the same format as the reference; the eventual maps
  // and HTML add text that is naturally unavailable at this point.
  const estimateContext = {
    tenantId: ctx.tenant,
    industry: null,
    callerKey: 'v9-finish-estimate',
    memory: ctx.memory
  }
  const [baseBuildMicro, baseReviewMicro] = guarded
    ? await Promise.all([
        estimateV9Call(
          v9BuildAgent,
          input({}, { round: 1 }),
          estimateContext,
          undefined,
          preparation
        ),
        estimateV9Call(
          v9ReviewAgent,
          input({}, { round: 1, pass_score: 90 }, [reference.images[0]!]),
          estimateContext,
          guardedLimits[v9ReviewAgent.name],
          preparation
        )
      ])
    : [0, 0]
  const preBuildMicro = baseBuildMicro + baseReviewMicro
  const cacheKey = `${guarded ? ctx.executionPolicy + ':' : ''}${bounded ? 'bounded:' : ''}${v9MapAgent.version}:${reference.digest}:${reference.canvas_width_px}:${reference.capture_scale}`
  const saved = await backend.readProvenMap(cacheKey)
  const unprovenSections: number[] = []
  let proven: V9ProvenMap
  if (saved) proven = checkedMap(saved, reference)
  else {
    const map = await runPrompt(
      v9MapAgent,
      '1A',
      ctx,
      input({}, {}, [], true),
      { reusable: true, finishingMicro: preBuildMicro }
    )
    if (
      map.canvas_width_px !== reference.canvas_width_px ||
      map.total_height_px !== reference.total_height_px
    )
      throw new Error('The master map changed the measured canvas.')
    const dissect = async (expected: V9Map['sections'][number]) => {
      const crop = await backend.cut(expected)
      const ordinal = expected.ordinal
      const section = await runPrompt(
        v9SectionAgent,
        `1B-${ordinal}`,
        ctx,
        input({ map }, { section: ordinal }, crop.images, true, crop.evidence),
        { reusable: true, finishingMicro: preBuildMicro }
      )
      verifySection(section, expected, reference)
      return { expected, crop, section }
    }
    const prove = async ({
      expected,
      crop,
      section: first
    }: Awaited<ReturnType<typeof dissect>>) => {
      const ordinal = expected.ordinal
      let section = first
      let highestSimilarity = -1
      let measuredTypography = false
      let closestResolved: V9Section | undefined
      let closestResolvedScore = -1
      const previewOnly = (message: string) => {
        if (!sonnet) throw new Error(message)
        unprovenSections.push(ordinal)
        return closestResolved ?? section
      }
      const changes: object[] = []
      for (let round = 1; ; round++) {
        let check = await backend.prove(section, measuredTypography)
        if (
          sonnet &&
          reference.reference_type === 'html' &&
          !measuredTypography &&
          check.similarity <= highestSimilarity
        ) {
          measuredTypography = true
          check = await backend.prove(section, true)
        }
        const score = check.similarity
        if (!Number.isFinite(score) || score < 0 || score > 100)
          throw new Error(`Section ${ordinal} has an invalid proof score.`)
        if (!section.unresolved.length && score > closestResolvedScore) {
          closestResolved = section
          closestResolvedScore = score
        }
        if (score <= highestSimilarity)
          return previewOnly(
            `Section ${ordinal}'s map proof stopped improving.`
          )
        if (sonnet && round > 2 && !check.matches)
          return previewOnly(
            `Section ${ordinal}'s redraw still differs from the reference.`
          )
        highestSimilarity = score
        const proof = await runPrompt(
          v9ProofAgent,
          `1C-${ordinal}-${round}`,
          ctx,
          input(
            {
              map,
              section,
              check: check.evidence,
              similarity: score,
              changes
            },
            { section: ordinal, round },
            [...crop.images, ...check.images],
            true,
            crop.evidence
          ),
          { reusable: true, finishingMicro: preBuildMicro }
        )
        verifySection(proof.section_map, expected, reference)
        if (
          proof.clean &&
          check.matches &&
          JSON.stringify(proof.section_map) === JSON.stringify(section)
        )
          return section.unresolved.length
            ? previewOnly(
                `Section ${ordinal} still has unresolved reference elements.`
              )
            : section
        if (JSON.stringify(proof.section_map) === JSON.stringify(section))
          return previewOnly(
            `Section ${ordinal}'s redraw has differences and no map correction.`
          )
        changes.push({
          changes: proof.changes,
          ignored: proof.ignored,
          similarity: score
        })
        section = proof.section_map
      }
    }
    const verified: V9Section[] = []
    if (guarded) {
      for (const expected of map.sections)
        verified.push(await prove(await dissect(expected)))
    } else {
      const dissections = await Promise.allSettled(map.sections.map(dissect))
      const plans = dissections.map((result) => {
        if (result.status === 'rejected') throw result.reason
        return result.value
      })
      for (const plan of plans) verified.push(await prove(plan))
    }
    proven = checkedMap(
      { map, sections: verified },
      reference,
      unprovenSections.length > 0
    )
    if (!unprovenSections.length) await backend.saveProvenMap(cacheKey, proven)
  }

  const slots = proven.sections.flatMap((section) =>
    section.image_slots.map((s) => s.slot_id)
  )
  const assignments = await runPrompt(
    v9PhotosAgent,
    '2',
    ctx,
    input({ proven }, { minimum_score: 70 }),
    { preparation: true, finishingMicro: preBuildMicro }
  )
  if (
    !covers(
      slots,
      assignments.assignments.map((a) => a.slot_id)
    )
  )
    throw new Error(
      'The photo matcher must assign every mapped image slot once.'
    )
  checkV9ProductAssignments(proven, assignments, brand)
  const missing = assignments.assignments
    .filter((a) => a.decision === 'generate')
    .map((a) => a.slot_id)
  const art = missing.length
    ? await runPrompt(
        v9ArtAgent,
        '3A',
        ctx,
        input({ proven, assignments }, { slots: missing }),
        { finishingMicro: preBuildMicro }
      )
    : { images: [] }
  if (
    !covers(
      missing,
      art.images.map((image) => image.slot_id)
    )
  )
    throw new Error('The art direction must cover exactly the requested slots.')

  checkV9SceneRequests(art)
  const generated = new Map<string, V9Asset>()
  const limitations = unprovenSections.map(
    (section) =>
      `Section ${section} has unverified reference details. Keep its measured layout for the review preview.`
  )
  for (const request of art.images) {
    if (request.mode === 'skip_css') continue
    let asset: V9Asset | undefined
    let edit: string | undefined
    for (let attempt = 1; attempt <= 3; attempt++) {
      asset = await backend.generate(request, asset, edit, preBuildMicro)
      const check = await runPrompt(
        v9ImageCheckAgent,
        `3C-${request.slot_id}-${attempt}`,
        ctx,
        input(
          {
            proven,
            assignments,
            art
          },
          {
            request,
            crop: bounded
              ? Object.fromEntries(
                  Object.entries(asset.evidence).filter(
                    ([key]) => key !== 'raw'
                  )
                )
              : asset.evidence,
            attempt
          },
          [asset.reviewImage ?? asset.image]
        ),
        { preparation: true, finishingMicro: preBuildMicro }
      )
      if (check.pass) {
        generated.set(request.slot_id, asset)
        break
      }
      edit = check.retry_instruction
    }
    if (!generated.has(request.slot_id)) {
      const replacement = await backend.fallback(request, assignments)
      if (replacement) generated.set(request.slot_id, replacement)
      limitations.push(
        replacement
          ? `The generated image for ${request.slot_id} did not pass review. The slot uses an approved brand photo.`
          : `The generated image for ${request.slot_id} did not pass review. The slot needs a product-led replacement.`
      )
    }
  }
  let assetMap = await backend.assets(proven, assignments, generated)
  let prior: { build: V9Build; review: V9Review } | null = null
  let rejectedBuild: { build: V9Build; issue: string } | null = null
  let repairedCompilation = false
  let best: {
    build: V9Build
    rendered: V9BuildEvidence
    review: V9Review
    passed: boolean
  } | null = null
  for (let round = 1; ; round++) {
    const ordinals = proven.map.sections.map((s) => s.ordinal)
    const work = {
      proven,
      assignments,
      art,
      asset_map: assetMap,
      limitations,
      prior,
      ...(rejectedBuild ? { rejected_build: rejectedBuild } : {})
    }
    const build: V9Build = await runPrompt(
      v9BuildAgent,
      `4-${round}`,
      ctx,
      input(work, {
        round,
        ...(rejectedBuild
          ? {
              repair:
                'Correct the compiler issue in rejected_build and keep the approved content, assets and layout. Return the full email.'
            }
          : {})
      }),
      {
        finishingMicro: guarded
          ? await estimateV9Call(
              v9ReviewAgent,
              input(work, { round, pass_score: 90 }, [reference.images[0]!]),
              estimateContext,
              guardedLimits[v9ReviewAgent.name],
              preparation
            )
          : 0
      }
    )
    if (
      JSON.stringify(build.sections.map((s) => s.ordinal)) !==
      JSON.stringify(ordinals)
    )
      throw new Error('The builder must return all mapped sections in order.')
    if (prior) {
      const affected = new Set(
        prior.review.sections
          .filter((s) => s.issues.length || s.score < 90)
          .map((s) => s.ordinal)
      )
      if (
        !prior.review.asset_actions.length &&
        !prior.review.content_flags.length
      )
        for (const section of build.sections) {
          const old = prior.build.sections.find(
            (s) => s.ordinal === section.ordinal
          )
          if (
            !affected.has(section.ordinal) &&
            JSON.stringify(old) !== JSON.stringify(section)
          )
            throw new Error(
              `The repair changed accepted section ${section.ordinal}.`
            )
        }
    }
    let rendered: V9BuildEvidence
    try {
      rendered = await backend.render(build, proven, assetMap)
    } catch (error) {
      if (!sonnet || repairedCompilation || !(error instanceof V9CompileError))
        throw error
      repairedCompilation = true
      rejectedBuild = { build, issue: error.message }
      continue
    }
    rejectedBuild = null
    const reviewed: V9Review = await runPrompt(
      v9ReviewAgent,
      `5-${round}`,
      ctx,
      input(
        {
          ...work,
          build,
          rendered: rendered.evidence
        },
        { round, pass_score: 90 },
        rendered.images
      )
    )
    if (
      !covers(
        ordinals,
        reviewed.sections.map((s) => s.ordinal)
      )
    )
      throw new Error('The review must score every built section exactly once.')
    const productAudit = v9ProductAuditIssues(
      build,
      reviewed,
      brand.evidence.products
    )
    const review: V9Review = {
      ...reviewed,
      content_flags: [...reviewed.content_flags, ...productAudit]
    }
    const checked = {
      ...rendered,
      product_issues: [...(rendered.product_issues ?? []), ...productAudit]
    }
    const passed =
      rendered.checks_pass &&
      checked.product_issues.length === 0 &&
      review.pass &&
      !review.asset_actions.length &&
      !review.content_flags.length &&
      review.defining_details_check.every((detail) => detail.present) &&
      review.sections.every(
        (s) =>
          s.score >= 90 && s.issues.every((issue) => issue.severity === 'minor')
      )
    if (unprovenSections.length)
      return {
        build,
        rendered: checked,
        review,
        passed: false,
        unprovenSections
      }
    if (passed) return { build, rendered: checked, review, passed }
    if (best && review.overall_score <= best.review.overall_score) return best
    best = { build, rendered: checked, review, passed }
    if (review.asset_actions.length)
      assetMap = await backend.repairAssets(review, assetMap)
    prior = { build, review }
  }
}
