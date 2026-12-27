import 'server-only'
import { createHash } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import { runAgent, type AiCall, type RunLog } from '@/features/agents/runtime'
import type { MemoryStore } from '@/features/agents/memory'
import { ownStoreSource } from '@/features/onboarding/store-source'
import { SupabaseOfferSource } from '@/features/offers/source'
import { offersAt, endOfLocalDay } from '@/features/email-build/ports'
import { checkedWork, type WorkProposal } from '@/features/gros/work-contract'
import { replicaAgent, replicaRepairAgent } from './agent'
import {
  replicaCheckpointSchema,
  replicaOutputSchema,
  type ReplicaOutput
} from './contracts'
import { readReplicaSource, type ReplicaSource } from './source'
import { compileReplica, replicaIssues } from './compile'
import { withoutFooter } from '@/features/brand-footer/render'
import { emailLinks } from '@/features/release-qa/checks'
import { replicaDraftMaxBytes, type ReplicaDesign } from './contracts'
import { ZodError, type z } from 'zod'
import { mergeReplicaRepair, sectionFidelityIssues } from './section-fidelity'
import { referenceDesignBudgetGroup, referenceDesignCall } from './budget'
import type { DesignReasoning } from '@/features/ai/design-models'
import { brandPhotoAssets } from './photo-assets'
import type { DesignPhoto } from '@/features/photo-tags/tags'

export type ReplicaProgress = z.infer<typeof replicaCheckpointSchema>
export type ReplicaResult =
  | { kind: 'ready'; proposal: WorkProposal; limitations: string[] }
  | { kind: 'repair'; progress: ReplicaProgress }
  | {
      kind: 'blocked'
      message: string
      uncertain?: boolean
      retryAfterSeconds?: number
      billing?: 'none' | 'usage' | 'unknown'
      costMicro?: number
      reservedMicro?: number
      settled?: boolean
    }

type ReplicaPending = Exclude<ReplicaResult, { kind: 'ready' }>
export type ReplicaRunInput = {
  tenant: string
  chat: string
  turn: string
  progress: ReplicaProgress
  reference?: ReplicaSource
}
export type ReplicaContext = {
  ai: AiCall
  memory: MemoryStore
  log: RunLog
  /** PHOTO-TAG-001: the admin's thinking level for this step. */
  reasoning?: DesignReasoning
}
export type BuiltReplica =
  | ReplicaPending
  | {
      kind: 'ready'
      output: ReplicaOutput
      design: ReplicaDesign
      limitations: string[]
      progress: ReplicaProgress
    }
export type CampaignReplicaResult =
  | ReplicaPending
  | {
      kind: 'ready'
      draft: ReplicaDesign
      limitations: string[]
      progress: ReplicaProgress
    }

/** Legacy chat keeps its small proposal contract. Campaign designs do not
 * pass their full HTML through that conversation-content envelope. */
export async function runReplica(
  db: SupabaseClient<Database>,
  input: ReplicaRunInput,
  ctx: ReplicaContext
): Promise<ReplicaResult> {
  const result = await buildReplica(db, input, ctx)
  if (
    result.kind === 'repair' &&
    new TextEncoder().encode(JSON.stringify(result.progress)).byteLength > 12000
  )
    return {
      kind: 'blocked',
      message:
        'This full email exceeds the chat preview size. Open it with Use this design in the campaign designer.'
    }
  if (result.kind !== 'ready') return result
  try {
    return {
      kind: 'ready',
      proposal: replicaProposal(
        input.progress.request,
        result.output,
        result.design.html,
        result.limitations
      ),
      limitations: result.limitations
    }
  } catch (error) {
    if (error instanceof ZodError)
      return {
        kind: 'blocked',
        message:
          'This full email exceeds the chat preview size. Open it with Use this design in the campaign designer.'
      }
    throw error
  }
}

/** Direct typed email artifact for the dedicated designer and renderer. */
export async function runCampaignReplica(
  db: SupabaseClient<Database>,
  input: ReplicaRunInput,
  ctx: ReplicaContext
): Promise<CampaignReplicaResult> {
  const result = await buildReplica(db, input, ctx)
  if (result.kind !== 'ready') return result
  return {
    kind: 'ready',
    draft: result.design,
    limitations: result.limitations,
    progress: result.progress
  }
}

export type DesignPrep = {
  reference: ReplicaSource
  store: Awaited<ReturnType<ReturnType<typeof ownStoreSource>['read']>> & {
    products: Awaited<
      ReturnType<ReturnType<typeof ownStoreSource>['read']>
    >['products']
  }
  designStore: Parameters<typeof compileReplica>[1] & { photos: DesignPhoto[] }
  photos: DesignPhoto[]
  offers: Awaited<ReturnType<typeof offersAt>>
  at: string
  storeDigest: string
  memory: MemoryStore
  budgetGroup: NonNullable<ReturnType<typeof referenceDesignBudgetGroup>>
}

/**
 * Everything one design step needs: the reference, the brand's current
 * store (featurable products only), its tagged photos and cut-outs, the
 * approved offers on the send day, the brand book and a fingerprint of
 * them. Shared by the one-call builder and Designer v2 (DES-V2-001).
 */
export async function prepareDesign(
  db: SupabaseClient<Database>,
  input: ReplicaRunInput,
  ctx: ReplicaContext
): Promise<DesignPrep | Extract<ReplicaPending, { kind: 'blocked' }>> {
  const p = input.progress
  const budgetGroup = referenceDesignBudgetGroup(input.turn)
  if (!budgetGroup)
    return {
      kind: 'blocked',
      message:
        'The design request identity could not be verified. Start a new design request.'
    }
  const [reference, savedStore] = await Promise.all([
    input.reference ??
      readReplicaSource(db, input.tenant, input.chat, p.request),
    ownStoreSource(db).read(input.tenant)
  ])
  if (p.digest && p.digest !== reference.digest)
    return {
      kind: 'blocked',
      message:
        'The reference changed during this build. Start again with the current reference.'
    }
  if (savedStore.sample)
    return {
      kind: 'blocked',
      message:
        'Save your real brand identity and catalog before replicating this email.'
    }
  const store = {
    ...savedStore,
    facts: {
      ...savedStore.facts,
      bannedPhrases: [
        ...savedStore.facts.bannedPhrases,
        ...(savedStore.neverWords ?? [])
      ]
    },
    products: savedStore.products
      .filter(
        (v) =>
          v.featurable &&
          v.image &&
          v.url &&
          (!p.request.selection ||
            p.request.selection.productIds.includes(v.id))
      )
      .slice(0, 40)
      // IMG-CUT-002: a cut-out's signed link never goes to the model; a
      // replica places the product's photo, as before.
      .map((v) => {
        const plain = { ...v }
        delete plain.cutout
        return plain
      })
  }
  if (
    p.request.selection &&
    p.request.selection.productIds.some(
      (id) => !store.products.some((v) => v.id === id)
    )
  )
    return {
      kind: 'blocked',
      message:
        'A selected product is no longer available. Rebuild the setup with current products.'
    }
  if (!store.products.length)
    return {
      kind: 'blocked',
      message:
        'Add at least one real, featurable catalog product with an image and link before building this email.'
    }
  // PHOTO-TAG-001: every brand photo with what GROS saw in it, and the
  // products' cut-outs. Cut-outs get a stable placeholder address (their
  // signed links change on every read); the compiler swaps in the real
  // link. Photos are left out of the brand fingerprint: a tag finishing
  // between the build and its correction must not block the correction;
  // the compiler still checks every picture against the current list.
  const { photos, cutoutLinks } = await brandPhotoAssets(
    db,
    input.tenant,
    store.products
  )
  const designStore = { ...store, photos, cutoutLinks }
  const today = new Date().toISOString()
  const plannedEnd = p.request.plannedDate
    ? endOfLocalDay(p.request.plannedDate, store.timezone)
    : null
  const at = plannedEnd && plannedEnd > today ? plannedEnd : today
  const currentOffers = await offersAt(
    new SupabaseOfferSource(db),
    input.tenant,
    at
  )
  const selection = p.request.selection
  const offers = selection
    ? {
        ...currentOffers,
        maxDiscountPercent:
          selection.offerCode === null
            ? 0
            : Math.min(
                currentOffers.maxDiscountPercent,
                currentOffers.codes.find((c) => c.code === selection.offerCode)
                  ?.percent ?? 0
              ),
        codes: currentOffers.codes.filter(
          (c) =>
            c.code === selection.offerCode &&
            c.percent <= currentOffers.maxDiscountPercent
        )
      }
    : currentOffers
  if (selection?.offerCode && !offers.codes.length)
    return {
      kind: 'blocked',
      message:
        'The selected offer is no longer approved for this send date. Review the campaign setup.'
    }
  // A resumed correction must not mix the candidate with changed brand DNA.
  const book =
    typeof ctx.memory.brandBook === 'function'
      ? await ctx.memory.brandBook(input.tenant)
      : null
  const storeDigest = createHash('sha256')
    .update(JSON.stringify({ store, offers, book }))
    .digest('hex')
  if (p.storeDigest && p.storeDigest !== storeDigest)
    return {
      kind: 'blocked',
      message:
        'Your brand, catalog or approved offers changed during this build. Start again to use the current brand DNA.'
    }
  const memory: MemoryStore =
    typeof ctx.memory.brandBook === 'function'
      ? {
          rulesFor: (query: Parameters<MemoryStore['rulesFor']>[0]) =>
            ctx.memory.rulesFor(query),
          brandBook: async () => book,
          ...(ctx.memory.promptEdit
            ? { promptEdit: (key: string) => ctx.memory.promptEdit!(key) }
            : {})
        }
      : ctx.memory
  return {
    reference,
    store,
    designStore,
    photos,
    offers,
    at,
    storeDigest,
    memory,
    budgetGroup
  }
}

/** A failed model step in the owner's words, with its billing state. */
export function blockedFromAgent(result: {
  code: string
  billing?: 'none' | 'usage' | 'unknown'
  costMicro?: number
  reservedMicro?: number
  settled?: boolean
  retryAfterSeconds?: number
}): Extract<ReplicaPending, { kind: 'blocked' }> {
  return {
    kind: 'blocked',
    uncertain:
      result.billing === 'unknown' ||
      (!result.billing && ['timeout', 'unavailable'].includes(result.code)),
    ...(result.billing ? { billing: result.billing } : {}),
    ...(result.costMicro !== undefined ? { costMicro: result.costMicro } : {}),
    ...(result.reservedMicro !== undefined
      ? { reservedMicro: result.reservedMicro }
      : {}),
    ...(result.settled !== undefined ? { settled: result.settled } : {}),
    ...(result.billing === 'none' &&
    result.settled !== false &&
    result.retryAfterSeconds !== undefined
      ? { retryAfterSeconds: result.retryAfterSeconds }
      : {}),
    message:
      result.billing === 'unknown'
        ? 'The design model did not return a confirmed result. Its reserved AI allowance remains held until usage is confirmed, and the request was not repeated.'
        : result.billing === 'none'
          ? 'The design model rejected this request before billable work. Your request is saved.'
          : result.code === 'timeout'
            ? 'The design model timed out before returning an email. This request may have used AI allowance and was not repeated.'
            : result.code === 'unavailable'
              ? 'The design model did not return a confirmed result. This request may have used AI allowance and was not repeated.'
              : result.code === 'cap_reached'
                ? 'The design or workspace AI allowance was reached. Your request is saved; no additional AI call was sent.'
                : 'The replication agent could not finish this design. Your request is saved; try again.'
  }
}

/**
 * The code checks on a complete candidate: a first candidate with findings
 * goes to its one correction, a corrected one with findings is refused,
 * a clean one is ready.
 */
export function checkCandidate(
  output: ReplicaOutput,
  prep: DesignPrep,
  p: ReplicaProgress
): BuiltReplica {
  const { reference, designStore, offers, at, storeDigest } = prep
  const fidelity = sectionFidelityIssues(output, reference)
  const findings = [
    ...replicaIssues(output, reference, designStore, offers, at),
    ...(p.engine === 'claude_html' ? [] : fidelity)
  ]
  const artifactFindings: string[] = []
  if (!replicaOutputSchema.safeParse(output).success)
    artifactFindings.push(
      'Reduce redundant markup while keeping every section; the complete corrected email exceeds its validated artifact limits.'
    )
  const html = compileReplica(output, designStore)
  const design: ReplicaDesign = {
    subject: output.subject,
    preview: output.preview,
    html,
    links: emailLinks(withoutFooter(html))
  }
  if (
    new TextEncoder().encode(JSON.stringify(design)).byteLength >
    replicaDraftMaxBytes
  )
    artifactFindings.push(
      `Reduce redundant markup and styling to fit the complete draft under ${replicaDraftMaxBytes} UTF-8 bytes. Preserve every section and all its content.`
    )
  // Apply checkpoint count/length bounds once after prioritizing storage fixes.
  const issues = [
    ...new Set(
      [...artifactFindings, ...findings].map((issue) => issue.slice(0, 300))
    )
  ].slice(0, 20)
  if (issues.length) {
    if (p.attempt === 0)
      return {
        kind: 'repair',
        progress: {
          ...p,
          attempt: 1,
          inFlight: false,
          digest: reference.digest,
          storeDigest,
          candidate: output,
          issues,
          designer: null
        }
      }
    return {
      kind: 'blocked',
      message: `The replica still needs changes: ${issues.slice(0, 3).join(' ')} No incomplete replacement was saved.`
    }
  }
  const limitations = [
    ...output.limitations,
    ...(p.engine === 'claude_html' ? fidelity.slice(0, 2) : []),
    'Rendered geometry checks do not score aesthetics or pixel similarity. Review the desktop and phone previews before export.'
  ]
  if (p.request.source === 'attachment' && !reference.html)
    limitations.push(
      'The layout was inferred from the visible screenshot; source HTML and any cropped-off content were unavailable.'
    )
  return {
    kind: 'ready',
    output,
    design,
    limitations,
    progress: {
      ...p,
      inFlight: false,
      digest: reference.digest,
      storeDigest,
      candidate: output,
      issues: [],
      designer: null
    }
  }
}

/** One bounded model step per durable turn claim. No provider-side writes. */
async function buildReplica(
  db: SupabaseClient<Database>,
  input: ReplicaRunInput,
  ctx: ReplicaContext
): Promise<BuiltReplica> {
  const p = input.progress
  const prep = await prepareDesign(db, input, ctx)
  if ('kind' in prep) return prep
  const { reference, store, photos, offers, budgetGroup } = prep
  const result = await runAgent(
    p.candidate ? replicaRepairAgent : replicaAgent,
    {
      request: p.request,
      reference: {
        html: reference.html,
        sections: reference.sections,
        visualMap: reference.visualMap,
        layout: reference.layout
      },
      images: reference.images,
      store: {
        brand: store.brand,
        products: store.products,
        photos,
        facts: store.facts,
        fonts: store.fonts,
        confirmed: store.confirmed,
        neverWords: store.neverWords,
        design: store.design,
        tokens: store.tokens,
        customerWords: store.customerWords,
        ownerExamples: store.ownerExamples
      },
      offers,
      repair: p.candidate ? { candidate: p.candidate, issues: p.issues } : null
    },
    {
      ...ctx,
      ai: (call) =>
        ctx.ai(
          referenceDesignCall(
            call,
            budgetGroup,
            !!p.candidate,
            // The campaign designer passes the admin's choice; the GROS chat
            // keeps its earlier, shorter thinking under its 60 s cap.
            ctx.reasoning ?? (p.candidate ? 'none' : 'low')
          )
        ),
      memory: prep.memory,
      tenantId: input.tenant,
      industry: store.industry,
      callerKey: `replica:${input.turn}:${p.attempt}`
    }
  )
  if (!result.ok) return blockedFromAgent(result)
  const output = p.candidate
    ? mergeReplicaRepair(p.candidate, result.output, p.issues)
    : result.output
  if (!output)
    return {
      kind: 'blocked',
      message:
        'The correction did not return every requested section. Your saved candidate was preserved; no incomplete replacement was saved.'
    }
  return checkCandidate(output, prep, p)
}

export function replicaProposal(
  request: ReplicaProgress['request'],
  output: ReplicaOutput,
  html: string,
  limitations: string[]
) {
  return checkedWork({
    kind: 'email',
    title: request.title,
    summary:
      'Reference layout rebuilt with your brand identity, real catalog assets and fresh copy.',
    content: [
      'Format: Designed email',
      ...(request.plannedDate ? [`Planned date: ${request.plannedDate}`] : []),
      `Subject: ${output.subject}`,
      `Preheader: ${output.preview}`,
      `Reference: ${request.source} ${request.id}`,
      '```html\n' + html + '\n```',
      'Review notes:\n' + limitations.map((v) => `- ${v}`).join('\n')
    ].join('\n\n'),
    steps: []
  })
}
