import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import { runAgent } from '@/features/agents/runtime'
import type { AiImage } from '@/lib/providers/contracts'
import {
  blockCatalog,
  blockContentJsonSchema
} from '@/features/email/blocks/catalog'
import type { DesignPhoto } from '@/features/photo-tags/tags'
import {
  blockedFromAgent,
  checkCandidate,
  prepareDesign,
  type BuiltReplica,
  type DesignPrep,
  type ReplicaContext,
  type ReplicaProgress,
  type ReplicaRunInput
} from '../run'
import {
  replicaOutputMaxBytes,
  replicaOutputSchema,
  type ReplicaOutput
} from '../contracts'
import { referenceDesignCall } from '../budget'
import type { ReplicaSource } from '../source'
import type { CaptureCrops } from '../capture'
import { blockSection } from './block-section'
import {
  designPlanAgent,
  sectionBuilderAgent,
  toPlan,
  type DesignPlan,
  type PlanInput,
  type PlanSection,
  type SectionBuild
} from './agents'
import { designerBlockTypes, type DesignerProgress } from './plan-schema'
import { contactSheetHtml, sheetPhotos } from './sheet'
import { nearestAllowedColour } from './block-section'

/** Pictures the designer needs a browser for. */
export type DesignerShots = {
  /** A page drawn at 600px wide, as a JPEG. */
  sheet: (html: string) => Promise<Uint8Array>
  crops: CaptureCrops
}

export type DesignerStep =
  | Exclude<BuiltReplica, { kind: 'blocked' }>
  /** A stop that keeps the sections already built (and paid for). */
  | (Extract<BuiltReplica, { kind: 'blocked' }> & {
      progress?: ReplicaProgress
    })
  | {
      kind: 'continue'
      progress: ReplicaProgress
      /** What the owner sees while the next step waits. */
      message: string
      /** A section call was turned away before any billable work. */
      retryAfterSeconds?: number
    }

/**
 * A browser picture must leave the step's model calls their four minutes
 * inside the five-minute worker lease.
 */
export const shotTimeoutMs = 25000
async function within<T>(work: Promise<T>, ms = shotTimeoutMs) {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      work,
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error('The picture took too long.')),
          ms
        )
      })
    ])
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Sections built at the same time in one step. Every call holds its
 * reservation on the design's allowance until it finishes, so a step keeps
 * a few, at no more than medium thinking (`sectionReasoning`).
 */
export const sectionsPerStep = 4

/** Section calls think at most at medium: the plan did the hard thinking. */
export const sectionReasoning = (
  choice: ReplicaContext['reasoning']
): NonNullable<ReplicaContext['reasoning']> =>
  !choice || choice === 'high' ? 'medium' : choice

/**
 * DES-V2-001: Designer v2 is on unless `REFERENCE_DESIGNER=v1`. It needs a
 * reference with measured sections (every library reference has them); a
 * correction always uses the one-call correction.
 */
export function designerApplies(
  progress: ReplicaProgress,
  reference: Pick<ReplicaSource, 'layout' | 'sections' | 'images'>,
  env: Record<string, string | undefined> = process.env
) {
  if (progress.designerOff) return false
  if (!progress.candidate && progress.designer) return true
  return (
    env.REFERENCE_DESIGNER !== 'v1' &&
    !progress.candidate &&
    !!reference.layout?.sections?.length &&
    reference.sections.length > 0 &&
    reference.images.length > 0
  )
}

const boxOf = (reference: ReplicaSource, ordinal: number) => {
  const s = reference.layout?.sections?.find((v) => v.ordinal === ordinal)
  return s ? { y: s.y, height: s.height } : null
}

const sectionEvidence = (s: ReplicaSource['sections'][number]) =>
  s.blueprint && !s.blueprint.truncated
    ? { blueprint: s.blueprint }
    : {
        ...(s.blueprint ? { blueprint: s.blueprint } : {}),
        html: s.html
          .replace(/data:image\/[^;]+;base64,[a-zA-Z0-9+/=]+/g, '[picture]')
          .slice(0, 2000)
      }

const storeSlice = (prep: DesignPrep) => ({
  brand: prep.store.brand,
  facts: prep.store.facts,
  fonts: prep.store.fonts,
  confirmed: prep.store.confirmed,
  neverWords: prep.store.neverWords,
  design: prep.store.design,
  tokens: prep.store.tokens,
  customerWords: prep.store.customerWords,
  ownerExamples: prep.store.ownerExamples
})

/**
 * The plan, made to fit the reference: exactly one entry per reference
 * section in order (a missing one is rebuilt custom from the reference),
 * only known photos and products, a real block only when the block exists,
 * and section colours from the palette.
 */
export function fitPlan(
  plan: DesignPlan,
  reference: Pick<ReplicaSource, 'sections'>,
  photos: readonly Pick<DesignPhoto, 'id'>[],
  products: readonly { id: string }[],
  brand: DesignPrep['store']['brand']
): DesignPlan {
  const photoIds = new Set(photos.map((p) => p.id))
  const productIds = new Set(products.map((p) => p.id))
  const byOrdinal = new Map<number, PlanSection>()
  for (const s of plan.sections)
    if (!byOrdinal.has(s.ordinal)) byOrdinal.set(s.ordinal, s)
  const blocks = new Set<string>(designerBlockTypes)
  return {
    ...plan,
    sections: reference.sections.map((ref) => {
      const s = byOrdinal.get(ref.ordinal)
      if (!s)
        return {
          ordinal: ref.ordinal,
          purpose: 'Reference section',
          build: 'custom' as const,
          block: null,
          content:
            'Rebuild this reference section for the brand with real products and fresh copy.',
          swap: '',
          photos: [],
          products: [],
          background: null
        }
      const block = s.build === 'block' && s.block && blocks.has(s.block)
      return {
        ...s,
        build: block ? ('block' as const) : ('custom' as const),
        block: block ? s.block : null,
        photos: [...new Set(s.photos.filter((id) => photoIds.has(id)))],
        products: [...new Set(s.products.filter((id) => productIds.has(id)))],
        background: s.background
          ? nearestAllowedColour(s.background, brand)
          : null
      }
    })
  }
}

/**
 * The whole email's HTML must fit the 48 KB design answer (and, while it is
 * built, the 80 KB saved progress), so each section gets its share.
 */
export const designHtmlBudget = 36000
export const sectionHtmlBudget = (sections: number) =>
  Math.min(
    10000,
    Math.max(800, Math.floor(designHtmlBudget / Math.max(1, sections)))
  )
/** How far over its share one section may go (the email is checked whole). */
const slack = 1.2
/** Markup without the spaces between tags (they change nothing). */
const tight = (html: string) => html.replace(/>\s+</g, '><').trim()

/**
 * One section's answer as HTML, or why it cannot be used. A planned block
 * is drawn by its own code; a custom section is the builder's HTML.
 */
export function sectionHtml(
  plan: PlanSection,
  answer: SectionBuild,
  brand: DesignPrep['store']['brand'],
  /** This section's share of the email's HTML (`sectionHtmlBudget`). */
  limit = 10000
):
  | { ok: true; html: string; via: 'block' | 'custom' }
  | { ok: false; reason: string } {
  const custom = tight(answer.html)
  if (plan.block && answer.mode === 'block') {
    let content: unknown
    try {
      content = JSON.parse(answer.blockJson)
    } catch {
      content = undefined
    }
    const drawn =
      content === undefined
        ? { ok: false as const, error: 'blockJson is not valid JSON.' }
        : blockSection(plan.block, content, brand)
    if (drawn.ok) {
      const html = tight(drawn.html)
      if (html.length <= Math.min(10000, Math.round(limit * slack)))
        return { ok: true, html, via: 'block' }
      if (!custom)
        return {
          ok: false,
          reason: `The block came out longer than this section's share of the email. Write this section as custom HTML under ${limit} characters instead.`
        }
    } else if (!custom)
      return {
        ok: false,
        reason: `The block content did not fit the block: ${drawn.error}`.slice(
          0,
          300
        )
      }
  }
  if (!custom)
    return {
      ok: false,
      reason: 'The section came back empty. Write its HTML.'
    }
  // A little over its share is fine; the whole email is checked again.
  const most = Math.min(10000, Math.round(limit * slack))
  if (custom.length > most)
    return {
      ok: false,
      reason: `The section HTML is ${custom.length} characters; keep it under ${limit}. Remove repeated styling and nesting.`
    }
  return { ok: true, html: custom, via: 'custom' }
}

/** The finished sections as one candidate email (code then checks it). */
export function assemble(plan: DesignPlan, built: DesignerProgress['built']) {
  const notes = built.map((b) => b.note.trim()).filter(Boolean)
  return {
    subject: plan.subject,
    preview: plan.preview,
    sections: [...built]
      .sort((a, b) => a.ordinal - b.ordinal)
      .map((b) => ({ ordinal: b.ordinal, purpose: b.purpose, html: b.html })),
    limitations: [...new Set([...plan.limitations, ...notes])]
      .map((v) => v.slice(0, 200))
      .slice(0, 6)
  } satisfies ReplicaOutput
}

/**
 * One step of Designer v2: the plan, or the next sections (up to
 * `sectionsPerStep` at the same time). When every section is built the
 * email goes through the same code checks as before, and on to its one
 * correction or to the renderer. No step repeats a model call whose result
 * is unknown: the worker marks a step in flight first.
 */
export async function runDesignerStep(
  db: SupabaseClient<Database>,
  input: ReplicaRunInput,
  ctx: ReplicaContext & { shots: DesignerShots }
): Promise<DesignerStep> {
  const p = input.progress
  // While sections are built, a catalog or offer change is not a reason to
  // stop: the finished email is checked against the store as it is then.
  const prep = await prepareDesign(
    db,
    { ...input, progress: { ...p, storeDigest: null } },
    ctx
  )
  if ('kind' in prep) return prep
  const { reference, store, photos, offers, budgetGroup } = prep
  const call = (key: string, section = false) => ({
    ...ctx,
    ai: (c: Parameters<typeof ctx.ai>[0]) =>
      ctx.ai(
        referenceDesignCall(
          c,
          budgetGroup,
          false,
          section ? sectionReasoning(ctx.reasoning) : ctx.reasoning
        )
      ),
    memory: prep.memory,
    tenantId: input.tenant,
    industry: store.industry,
    callerKey: `designer:${input.turn}:${key}`
  })
  const base = {
    ...p,
    inFlight: false,
    digest: reference.digest,
    storeDigest: prep.storeDigest
  }

  if (!p.designer) {
    const sheet = sheetPhotos(photos, prep.designStore.cutoutLinks)
    const images: AiImage[] = [reference.images[0]!]
    const visualMap = [reference.visualMap[0] ?? 'Visual 1: the reference.']
    if (sheet.length)
      try {
        const bytes = await within(ctx.shots.sheet(contactSheetHtml(sheet)))
        images.push({
          mediaType: 'image/jpeg',
          base64: Buffer.from(bytes).toString('base64')
        })
        visualMap.push(
          `Visual 2: contact sheet of ${sheet.length} brand photos, labelled ${sheet.map((s) => s.id).join(', ')}.`
        )
      } catch {
        visualMap.push(
          'No contact sheet: the brand photos could not be drawn. Choose from their tags.'
        )
      }
    const planInput: PlanInput = {
      brief: p.request.brief,
      reference: {
        width: reference.layout?.width ?? 600,
        height: reference.layout?.height ?? 0,
        sections: reference.sections.map((s) => ({
          ordinal: s.ordinal,
          box: boxOf(reference, s.ordinal),
          ...sectionEvidence(s)
        }))
      },
      images,
      visualMap,
      store: { ...storeSlice(prep), products: store.products, photos },
      offers,
      blocks: blockCatalog.filter((b) => b.type !== 'footer')
    }
    const result = await runAgent(designPlanAgent, planInput, call('plan'))
    if (!result.ok)
      return refusedUnbilled(result)
        ? fallBack(base, result)
        : blockedFromAgent(result)
    const plan = fitPlan(
      toPlan(result.output, p.request.title),
      reference,
      photos,
      store.products,
      store.brand
    )
    return {
      kind: 'continue',
      progress: {
        ...base,
        designer: {
          plan,
          built: [],
          retries: [],
          failed: [],
          shortened: [],
          photos: photos
            .filter((ph) => plan.sections.some((s) => s.photos.includes(ph.id)))
            .map((ph) => ({ id: ph.id, url: ph.url }))
        }
      },
      message: `Plan ready: building ${plan.sections.length} sections`
    }
  }

  // A design that stopped on a refused section comes back here only by the
  // owner's retry: those sections get a fresh first try.
  const d: DesignerProgress = p.designer.failed.length
    ? {
        ...p.designer,
        failed: [],
        retries: p.designer.retries.filter(
          (r) => !p.designer!.failed.includes(r.ordinal)
        )
      }
    : p.designer
  const done = new Set(d.built.map((b) => b.ordinal))
  const pending = d.plan.sections.filter((s) => !done.has(s.ordinal))
  if (!pending.length) return finish(d, prep, p, base)
  const batch = pending.slice(0, sectionsPerStep)
  const limit = sectionHtmlBudget(d.plan.sections.length)
  const boxes = batch.map((s) => boxOf(reference, s.ordinal))
  let crops: Uint8Array[] = []
  if (boxes.every(Boolean))
    try {
      crops = await within(
        ctx.shots.crops(
          Buffer.from(reference.images[0]!.base64, 'base64'),
          reference.layout?.width ?? 600,
          boxes as { y: number; height: number }[]
        )
      )
    } catch {
      crops = []
    }
  // The plan's photo ids, resolved by the address saved with the plan.
  const byUrl = new Map(photos.map((ph) => [ph.url, ph]))
  const byId = new Map(
    d.photos.flatMap((saved) => {
      const ph = byUrl.get(saved.url)
      return ph ? [[saved.id, ph] as const] : []
    })
  )
  const all = d.plan.sections
  const results = await Promise.all(
    batch.map(async (section, i) => {
      const ref = reference.sections.find((s) => s.ordinal === section.ordinal)
      const at = all.findIndex((s) => s.ordinal === section.ordinal)
      const retry =
        d.retries.find((r) => r.ordinal === section.ordinal)?.reason ?? null
      const chosen = section.photos
        .map((id) => byId.get(id))
        .filter((v): v is DesignPhoto => !!v)
      const products = store.products.filter((pr) =>
        section.products.includes(pr.id)
      )
      // The cut-outs of this section's products, besides its chosen photos.
      const cutouts = photos.filter(
        (ph) =>
          ph.kind === 'cutout' &&
          !!ph.product &&
          section.products.includes(ph.product.id) &&
          !chosen.includes(ph)
      )
      const block = section.block
        ? (() => {
            const def = blockCatalog.find((b) => b.type === section.block)!
            return { ...def, schema: blockContentJsonSchema(section.block) }
          })()
        : null
      const crop = crops[i]
      const answer = await runAgent(
        sectionBuilderAgent,
        {
          brief: p.request.brief,
          subject: d.plan.subject,
          look: d.plan.look,
          section,
          neighbours: [all[at - 1], all[at + 1]]
            .filter((v): v is PlanSection => !!v)
            .map((v) => ({
              ordinal: v.ordinal,
              purpose: v.purpose,
              background: v.background
            })),
          reference: {
            width: reference.layout?.width ?? 600,
            box: boxOf(reference, section.ordinal),
            // Without its own crop the builder sees the whole email and
            // must look only inside its box.
            picture: crop ? 'section' : 'full',
            ...(ref ? sectionEvidence(ref) : {})
          },
          images: crop
            ? [
                {
                  mediaType: 'image/jpeg',
                  base64: Buffer.from(crop).toString('base64')
                }
              ]
            : [reference.images[0]!],
          store: {
            ...storeSlice(prep),
            products,
            photos: [...chosen, ...cutouts]
          },
          offers,
          block,
          maxHtmlChars: limit,
          retry
        },
        call(`s${section.ordinal}:${retry ? 1 : 0}`, true)
      )
      return { section, answer, retried: !!retry }
    })
  )

  const built = [...d.built]
  // A retry reason stays until that section gets an answer.
  const answered = new Set(
    results.filter((r) => r.answer.ok).map((r) => r.section.ordinal)
  )
  const retries = d.retries.filter((r) => !answered.has(r.ordinal))
  const failed: number[] = []
  const refuse = (ordinal: number, retried: boolean, reason: string) => {
    if (retried) failed.push(ordinal)
    else retries.push({ ordinal, reason: reason.slice(0, 300) })
  }
  type Refusal = Extract<(typeof results)[number]['answer'], { ok: false }>
  let refused: Refusal | null = null
  const uncertain = (a: Refusal) =>
    a.billing === 'unknown' ||
    (!a.billing && ['timeout', 'unavailable'].includes(a.code))
  for (const { section, answer, retried } of results) {
    if (!answer.ok) {
      // An answer that came back in the wrong shape is a known result:
      // that section is rebuilt once, like any unusable answer.
      if (answer.code === 'invalid_output') {
        refuse(
          section.ordinal,
          retried,
          `The answer did not fit the required format: html at most 10,000 characters (aim for ${limit}), blockJson at most 6,000, note at most 200.`
        )
        continue
      }
      // Unknown results come first: they must never be repeated.
      if (!refused || (uncertain(answer) && !uncertain(refused)))
        refused = answer
      continue
    }
    const html = sectionHtml(section, answer.output, store.brand, limit)
    if (html.ok)
      built.push({
        ordinal: section.ordinal,
        purpose: section.purpose,
        html: html.html,
        via: html.via,
        note: answer.output.note.slice(0, 200)
      })
    else refuse(section.ordinal, retried, html.reason)
  }
  const next = progressAfter(d, built, retries, failed)
  const keep = { ...base, designer: next }
  const grew = next.built.length > d.built.length
  if (refused) {
    // The model refuses section requests outright: finish with the
    // one-call designer instead of stopping (the plan cost is spent).
    if (refusedUnbilled(refused) && !grew) return fallBack(base, refused)
    const blocked = blockedFromAgent(refused)
    // A call turned away before any billable work waits and continues;
    // the sections that did finish are kept.
    if (
      blocked.billing === 'none' &&
      blocked.settled === true &&
      !blocked.uncertain &&
      blocked.retryAfterSeconds !== undefined
    )
      return continueWith(keep, 'The design model is busy. Retrying shortly…', {
        retryAfterSeconds: blocked.retryAfterSeconds
      })
    // The design allowance was full while other sections held theirs:
    // those have finished now, so the next step tries again. Only a step
    // that built nothing stops.
    if (refused.code === 'cap_reached' && grew && !failed.length)
      return continueWith(
        keep,
        `Built ${next.built.length} of ${next.plan.sections.length} sections`
      )
    return { ...blocked, progress: keep }
  }
  if (failed.length)
    return {
      kind: 'blocked',
      progress: keep,
      message: `Section ${failed.join(', ')} could not be built after two tries. The finished sections are saved; try again to rebuild the rest.`
    }
  if (next.built.length === next.plan.sections.length)
    return finish(next, prep, p, base)
  return continueWith(
    keep,
    `Built ${next.built.length} of ${next.plan.sections.length} sections`
  )
}

type Failed = {
  ok: false
  code: string
  billing?: 'none' | 'usage' | 'unknown'
  settled?: boolean
  retryAfterSeconds?: number
  diagnostic?: string
}

/**
 * A request the model refused before any billable work, for a reason that
 * waiting will not fix (not busy, not the allowance).
 */
export function refusedUnbilled(result: Failed) {
  return (
    result.billing === 'none' &&
    result.settled !== false &&
    result.retryAfterSeconds === undefined &&
    result.code !== 'cap_reached' &&
    result.code !== 'setup_required' &&
    result.code !== 'provider_account'
  )
}

/**
 * Designer v2 could not run (the model refused its requests): the design
 * continues with the one-call designer, as before Designer v2, instead of
 * stopping with "rejected before billable work".
 */
function fallBack(base: ReplicaProgress, result: Failed): DesignerStep {
  console.warn(
    `[designer-v2] falling back to the one-call designer: ${result.code} ${result.diagnostic ?? ''}`.trim()
  )
  return {
    kind: 'continue',
    progress: { ...base, designer: null, designerOff: true },
    message: 'Designing your email from the full reference'
  }
}

/** Progress after a step: built plan entries shrink to what is still needed. */
function progressAfter(
  d: DesignerProgress,
  built: DesignerProgress['built'],
  retries: DesignerProgress['retries'],
  failed: number[]
): DesignerProgress {
  const isBuilt = new Set(built.map((b) => b.ordinal))
  return {
    plan: {
      ...d.plan,
      sections: d.plan.sections.map((s) =>
        isBuilt.has(s.ordinal)
          ? { ...s, content: '-', swap: '', photos: [], products: [] }
          : s
      )
    },
    built: [...built].sort((a, b) => a.ordinal - b.ordinal),
    retries,
    failed,
    shortened: d.shortened,
    photos: d.photos
  }
}

/** Saved progress above this is never written (the row allows 80 KB). */
const progressLimitBytes = 76000
const bytes = (v: unknown) =>
  new TextEncoder().encode(JSON.stringify(v)).byteLength

function continueWith(
  progress: ReplicaProgress,
  message: string,
  extra: { retryAfterSeconds?: number } = {}
): DesignerStep {
  if (bytes(progress) > progressLimitBytes)
    return {
      kind: 'blocked',
      message:
        'The design is growing larger than an email allows. Your reference is saved; try a shorter reference.'
    }
  return { kind: 'continue', progress, message, ...extra }
}

/**
 * Every section is built: one candidate email, through the same checks as
 * before. An email over the size limit first sends its largest sections
 * (each once) back to be written shorter, instead of failing.
 */
function finish(
  d: DesignerProgress,
  prep: DesignPrep,
  p: ReplicaProgress,
  base: ReplicaProgress
): DesignerStep {
  const output = assemble(d.plan, d.built)
  const over = bytes(output) - replicaOutputMaxBytes
  if (over > 0 || !replicaOutputSchema.safeParse(output).success) {
    const limit = sectionHtmlBudget(d.plan.sections.length)
    const shorten: number[] = []
    let freed = 0
    for (const b of [...d.built].sort(
      (a, b) => b.html.length - a.html.length
    )) {
      if (freed > Math.max(over, 0) && shorten.length) break
      if (d.shortened.includes(b.ordinal)) continue
      shorten.push(b.ordinal)
      freed += b.html.length - limit
    }
    if (!shorten.length || freed < over)
      return {
        kind: 'blocked',
        message:
          'The finished design is larger than an email allows. Your reference is saved; try a shorter reference.'
      }
    const next: DesignerProgress = {
      ...d,
      built: d.built.filter((b) => !shorten.includes(b.ordinal)),
      retries: [
        ...d.retries.filter((r) => !shorten.includes(r.ordinal)),
        ...shorten.map((ordinal) => ({
          ordinal,
          reason: `The whole email is too long. Rebuild this section much shorter: under ${limit} characters, with less repeated styling and nesting.`
        }))
      ],
      shortened: [...d.shortened, ...shorten]
    }
    return continueWith(
      { ...base, designer: next },
      'Shortening the longest sections to fit one email'
    )
  }
  // From here the design is one candidate, checked and corrected as before.
  return checkCandidate(output, prep, { ...p, designer: null })
}
