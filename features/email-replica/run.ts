import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import { runAgent, type AiCall, type RunLog } from '@/features/agents/runtime'
import type { MemoryStore } from '@/features/agents/memory'
import { ownStoreSource } from '@/features/brand/onboarding/store-source'
import { SupabaseOfferSource } from '@/features/plan/offers/source'
import { offersAt, endOfLocalDay } from '@/features/email/build/ports'
import { checkedWork, type WorkProposal } from '@/features/gros/work-contract'
import { replicaAgent, replicaRepairAgent } from './agent'
import { replicaCheckpointSchema, type ReplicaOutput } from './contracts'
import { readReplicaSource, type ReplicaSource } from './source'
import { compileReplica, replicaIssues } from './compile'
import { emailLinks } from '@/features/email/release-qa/checks'
import { replicaDraftMaxBytes, type ReplicaDesign } from './contracts'
import { ZodError, type z } from 'zod'

export type ReplicaProgress = z.infer<typeof replicaCheckpointSchema>
export type ReplicaResult =
  | { kind: 'ready'; proposal: WorkProposal; limitations: string[] }
  | { kind: 'repair'; progress: ReplicaProgress }
  | {
      kind: 'blocked'
      message: string
      uncertain?: boolean
      retryAfterSeconds?: number
    }

type ReplicaPending = Exclude<ReplicaResult, { kind: 'ready' }>
type ReplicaRunInput = {
  tenant: string
  chat: string
  turn: string
  progress: ReplicaProgress
  reference?: ReplicaSource
}
type ReplicaContext = { ai: AiCall; memory: MemoryStore; log: RunLog }
type BuiltReplica =
  | ReplicaPending
  | {
      kind: 'ready'
      output: ReplicaOutput
      design: ReplicaDesign
      limitations: string[]
    }
export type CampaignReplicaResult =
  | ReplicaPending
  | {
      kind: 'ready'
      draft: ReplicaDesign
      limitations: string[]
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
    limitations: result.limitations
  }
}

/** One bounded model step per durable turn claim. No provider-side writes. */
async function buildReplica(
  db: SupabaseClient<Database>,
  input: ReplicaRunInput,
  ctx: ReplicaContext
): Promise<BuiltReplica> {
  const p = input.progress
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
      .filter((v) => v.featurable && v.image && v.url)
      .slice(0, 40)
      // IMG-CUT-002: a cut-out's signed link never goes to the model; a
      // replica places the product's photo, as before.
      .map((v) => {
        const plain = { ...v }
        delete plain.cutout
        return plain
      })
  }
  if (!store.products.length)
    return {
      kind: 'blocked',
      message:
        'Add at least one real, featurable catalog product with an image and link before building this email.'
    }
  const today = new Date().toISOString()
  const plannedEnd = p.request.plannedDate
    ? endOfLocalDay(p.request.plannedDate, store.timezone)
    : null
  const at = plannedEnd && plannedEnd > today ? plannedEnd : today
  const offers = await offersAt(new SupabaseOfferSource(db), input.tenant, at)
  const result = await runAgent(
    p.candidate ? replicaRepairAgent : replicaAgent,
    {
      request: p.request,
      reference: {
        html: reference.html,
        sections: reference.sections,
        visualMap: reference.visualMap
      },
      images: reference.images,
      store: {
        brand: store.brand,
        products: store.products,
        facts: store.facts,
        fonts: store.fonts,
        confirmed: store.confirmed,
        neverWords: store.neverWords
      },
      offers,
      repair: p.candidate ? { candidate: p.candidate, issues: p.issues } : null
    },
    {
      ...ctx,
      tenantId: input.tenant,
      industry: store.industry,
      callerKey: `replica:${input.turn}:${p.attempt}`
    }
  )
  if (!result.ok)
    return {
      kind: 'blocked',
      uncertain: ['timeout', 'unavailable'].includes(result.code),
      ...(result.code === 'unavailable' &&
      result.retryAfterSeconds !== undefined
        ? { retryAfterSeconds: result.retryAfterSeconds }
        : {}),
      message:
        result.code === 'timeout'
          ? 'The design model timed out before returning an email. This request may have used AI allowance and was not repeated.'
          : result.code === 'unavailable'
            ? 'The design model did not return a confirmed result. This request may have used AI allowance and was not repeated.'
            : result.code === 'cap_reached'
              ? 'The workspace AI allowance was reached. Your request is saved.'
              : 'The replication agent could not finish this design. Your request is saved; try again.'
    }
  const output = result.output
  const issues = replicaIssues(output, reference, store, offers, at)
  const html = compileReplica(output, store)
  const design: ReplicaDesign = {
    subject: output.subject,
    preview: output.preview,
    html,
    links: emailLinks(html)
  }
  if (
    new TextEncoder().encode(JSON.stringify(design)).byteLength >
    replicaDraftMaxBytes
  )
    issues.push(
      `Reduce redundant markup and styling to fit the complete draft under ${replicaDraftMaxBytes} UTF-8 bytes. Preserve every section and all its content.`
    )
  if (issues.length) {
    if (p.attempt === 0)
      return {
        kind: 'repair',
        progress: {
          ...p,
          attempt: 1,
          inFlight: false,
          digest: reference.digest,
          candidate: output,
          issues
        }
      }
    return {
      kind: 'blocked',
      message: `The replica still needs changes: ${issues.slice(0, 3).join(' ')} No incomplete replacement was saved.`
    }
  }
  const limitations = [
    ...output.limitations,
    'The layout has not been scored by a rendered visual comparison. Review the desktop and phone previews before export.'
  ]
  if (p.request.source === 'attachment' && !reference.html)
    limitations.push(
      'The layout was inferred from the visible screenshot; source HTML and any cropped-off content were unavailable.'
    )
  return {
    kind: 'ready',
    output,
    design,
    limitations
  }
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
