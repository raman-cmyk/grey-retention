import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import { runAgent } from '@/features/agents/runtime'
import type { AiImage } from '@/lib/providers/contracts'
import { blockCatalog, blockContentJsonSchema } from '@/features/blocks/catalog'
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
import { replicaOutputSchema, type ReplicaOutput } from '../contracts'
import { referenceDesignCall } from '../budget'
import type { ReplicaSource } from '../source'
import type { CaptureCrops } from '../capture'
import { blockSection } from './block-section'
import {
  designPlanAgent,
  sectionBuilderAgent,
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
  | BuiltReplica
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

/** Sections built at the same time in one step. */
export const sectionsPerStep = 6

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

/** Markup without the spaces between tags (they change nothing). */
const tight = (html: string) => html.replace(/>\s+</g, '><').trim()

/**
 * One section's answer as HTML, or why it cannot be used. A planned block
 * is drawn by its own code; a custom section is the builder's HTML.
 */
export function sectionHtml(
  plan: PlanSection,
  answer: SectionBuild,
  brand: DesignPrep['store']['brand']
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
      if (html.length <= 10000) return { ok: true, html, via: 'block' }
      if (!custom)
        return {
          ok: false,
          reason:
            'The block came out longer than one section allows. Write this section as custom HTML instead.'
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
  if (custom.length > 10000)
    return {
      ok: false,
      reason:
        'The section HTML is over 10,000 characters. Remove repeated styling and nesting.'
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
  const prep = await prepareDesign(db, input, ctx)
  if ('kind' in prep) return prep
  const { reference, store, photos, offers, budgetGroup } = prep
  const call = (key: string) => ({
    ...ctx,
    ai: (c: Parameters<typeof ctx.ai>[0]) =>
      ctx.ai(referenceDesignCall(c, budgetGroup, false, ctx.reasoning)),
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
    if (!result.ok) return blockedFromAgent(result)
    const plan = fitPlan(
      result.output,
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
          photos: photos
            .filter((ph) => plan.sections.some((s) => s.photos.includes(ph.id)))
            .map((ph) => ({ id: ph.id, url: ph.url }))
        }
      },
      message: `Plan ready: building ${plan.sections.length} sections`
    }
  }

  const d = p.designer
  const done = new Set(d.built.map((b) => b.ordinal))
  const failed = new Set(d.failed)
  const pending = d.plan.sections.filter(
    (s) => !done.has(s.ordinal) && !failed.has(s.ordinal)
  )
  if (!pending.length) {
    if (failed.size)
      return {
        kind: 'blocked',
        message: `Section ${[...failed].join(', ')} could not be built after two tries. Your reference is saved; try again.`
      }
    return finish(d, prep, p)
  }
  const batch = pending.slice(0, sectionsPerStep)
  let crops: Uint8Array[] = []
  try {
    const shot = Buffer.from(reference.images[0]!.base64, 'base64')
    const boxes = batch.map((s) => boxOf(reference, s.ordinal))
    if (boxes.every(Boolean))
      crops = await within(
        ctx.shots.crops(
          shot,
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
            ...(ref ? sectionEvidence(ref) : {})
          },
          images: crops[i]
            ? [
                {
                  mediaType: 'image/jpeg',
                  base64: Buffer.from(crops[i]!).toString('base64')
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
          retry
        },
        call(`s${section.ordinal}:${retry ? 1 : 0}`)
      )
      return { section, answer, retried: !!retry }
    })
  )

  const built = [...d.built]
  const retries = d.retries.filter(
    (r) => !batch.some((s) => s.ordinal === r.ordinal)
  )
  const failedNow = [...d.failed]
  let refused: (typeof results)[number]['answer'] | null = null
  for (const { section, answer, retried } of results) {
    if (!answer.ok) {
      // Unknown results come first: they must never be repeated.
      const uncertain = (a: typeof answer) =>
        !a.ok &&
        (a.billing === 'unknown' ||
          (!a.billing && ['timeout', 'unavailable'].includes(a.code)))
      if (!refused || (uncertain(answer) && !uncertain(refused)))
        refused = answer
      continue
    }
    const html = sectionHtml(section, answer.output, store.brand)
    if (html.ok)
      built.push({
        ordinal: section.ordinal,
        purpose: section.purpose,
        html: html.html,
        via: html.via,
        note: answer.output.note.slice(0, 200)
      })
    else if (retried) failedNow.push(section.ordinal)
    else retries.push({ ordinal: section.ordinal, reason: html.reason })
  }
  const shrink = (s: PlanSection): PlanSection =>
    built.some((b) => b.ordinal === s.ordinal)
      ? { ...s, content: '-', swap: '', photos: [], products: [] }
      : s
  const next: DesignerProgress = {
    plan: { ...d.plan, sections: d.plan.sections.map(shrink) },
    built: built.sort((a, b) => a.ordinal - b.ordinal),
    retries,
    failed: failedNow,
    photos: d.photos
  }
  if (refused && !refused.ok) {
    const blocked = blockedFromAgent(refused)
    // A call turned away before any billable work waits and continues;
    // the sections that did finish are kept.
    if (
      blocked.billing === 'none' &&
      blocked.settled === true &&
      !blocked.uncertain &&
      blocked.retryAfterSeconds !== undefined
    )
      return {
        kind: 'continue',
        progress: { ...base, designer: next },
        message: 'The design model is busy. Retrying shortly…',
        retryAfterSeconds: blocked.retryAfterSeconds
      }
    return blocked
  }
  if (next.built.length === next.plan.sections.length)
    return finish(next, prep, p)
  return {
    kind: 'continue',
    progress: { ...base, designer: next },
    message: `Built ${next.built.length} of ${next.plan.sections.length} sections`
  }
}

function finish(
  d: DesignerProgress,
  prep: DesignPrep,
  p: ReplicaProgress
): BuiltReplica {
  const output = assemble(d.plan, d.built)
  if (!replicaOutputSchema.safeParse(output).success)
    return {
      kind: 'blocked',
      message:
        'The finished design is larger than an email allows. Your reference is saved; try a shorter reference or try again.'
    }
  // From here the design is one candidate, checked and corrected as before.
  return checkCandidate(output, prep, { ...p, designer: null })
}
