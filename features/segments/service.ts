import 'server-only'
import { z } from 'zod'
import type { SupabaseClient } from '@supabase/supabase-js'
import { SupabaseBudgetLedger } from '@/features/ai/budget-ledger'
import { chatAi } from '@/features/ai/chat'
import type { ClientRequestContext } from '@/features/auth/domain/types'
import { readPages } from '@/lib/providers/klaviyo/catalog'
import { matchAudience, sameAudienceRules } from './audience-match'
import { describedSegmentBody } from '@/lib/providers/klaviyo/described-segment'
import {
  audienceProposal,
  proposedAudienceId,
  type AudienceProposal
} from './audience-proposal'
import { segmentPeople } from '@/features/segments/people'
import { liveSource } from '@/features/klaviyo-push/live'
import { listCatalog } from '@/features/onboarding/catalog/read'
import { readKlaviyoHistory } from '@/features/onboarding/history/read'
import { localDateTime } from '@/lib/local-time'
import { findStoreMetrics } from '@/lib/providers/klaviyo/catalog'
import {
  KlaviyoError,
  type KlaviyoClient
} from '@/lib/providers/klaviyo/client'
import { segmentCheckPath } from '@/lib/providers/klaviyo/savings'
import type { Database, Json } from '@/lib/supabase/database.types'
import {
  productsFor,
  proposeSegment,
  safeSegment,
  segmentCheck,
  segmentDescribeInstructions,
  segmentDescribeOutput,
  segmentDescribePromptVersion,
  type SegmentProposal
} from './describe'
import { madeDb } from './made'
import {
  checkSegment,
  missingMetrics,
  segmentDefinition,
  type SegmentDefinition
} from './rules'

type Db = SupabaseClient<Database>
const channel = z.enum(['email', 'sms'])
const words = z.string().trim().min(3).max(500)
export const segmentRequest = z.discriminatedUnion('op', [
  z.strictObject({ op: z.literal('describe'), channel, words }),
  z.strictObject({ op: z.literal('propose'), channel, words }),
  z.strictObject({
    op: z.literal('create'),
    channel,
    words,
    segment: segmentDefinition
  }),
  z.strictObject({
    op: z.literal('people'),
    id: z.string().regex(/^[A-Za-z0-9]{1,32}$/)
  })
])
export type MadeSegment = {
  id: string
  label: string
  excluded?: string[]
  proposal?: AudienceProposal
  people?: number | null
}
export type SegmentAnswer =
  | { proposal: SegmentProposal }
  | { proposed: MadeSegment; proposal: SegmentProposal }
  | { made: MadeSegment }
  | { people: number | null }

/** A refusal in words the owner can act on. */
export class SegmentProblem extends Error {}

const providerWords: Partial<Record<KlaviyoError['kind'], string>> = {
  bad_key: 'Your Klaviyo key stopped working. Reconnect Klaviyo in Settings.',
  missing_scope:
    'Your Klaviyo key cannot make segments. Give it full access to Segments, then try again.',
  rate_limited: 'Klaviyo is busy. Try again in a minute.',
  unavailable: 'Klaviyo did not answer. Try again in a minute.',
  write_locked: 'Writing to Klaviyo is switched off for GROS right now.'
}
export const segmentProblem = (error: unknown) =>
  error instanceof SegmentProblem
    ? error.message
    : error instanceof KlaviyoError
      ? (providerWords[error.kind] ??
        'Klaviyo did not accept this segment. Describe it another way.')
      : 'The segment could not be made. Try again.'

const segmentId = z.string().regex(/^[A-Za-z0-9]{1,32}$/)
const createdRow = z.object({ data: z.object({ id: segmentId }) })
const candidate = z.object({
  id: segmentId,
  attributes: z.object({
    name: z.string(),
    is_active: z.boolean().nullish(),
    definition: z.unknown().refine((value) => {
      if (!value || typeof value !== 'object' || Array.isArray(value))
        return false
      const groups = (value as Record<string, unknown>).condition_groups
      return Array.isArray(groups) && groups.length > 0
    }, 'Audience conditions are unavailable')
  })
})

/** Every page is needed before concluding that no reusable audience exists. */
async function existingAudiences(client: KlaviyoClient, deadline: number) {
  const read = await readPages(
    client,
    '/api/segments?page[size]=100&fields[segment]=name,definition,is_active',
    'segments:read',
    50,
    () => Date.now() < deadline,
    (body) => {
      const records: z.infer<typeof candidate>[] = []
      let skipped = 0
      for (const row of body.data) {
        const parsed = candidate.safeParse(row)
        if (parsed.success) records.push(parsed.data)
        else skipped++
      }
      return { records, skipped }
    }
  )
  if (!read.complete || read.skipped)
    throw new SegmentProblem(
      'Your existing audiences could not be checked completely. Try again before preparing this campaign.'
    )
  return read.records
}

const metricNames = {
  openedEmail: 'Opened Email',
  clickedEmail: 'Clicked Email',
  placedOrder: 'Placed Order',
  viewedProduct: 'Viewed Product',
  addedToCart: 'Added to Cart',
  startedCheckout: 'Started Checkout'
} as const

export type SegmentDeps = {
  connect?: (tenant: string) => Promise<KlaviyoClient | null>
  ai?: typeof chatAi
  now?: () => Date
}

async function describe(
  tenant: string,
  timezone: string,
  db: Db,
  x: { channel: 'email' | 'sms'; words: string },
  deps: SegmentDeps
): Promise<SegmentAnswer> {
  const [catalog, history] = await Promise.all([
    listCatalog(db, tenant, { synthetic: false }).catch(() => []),
    readKlaviyoHistory(db, tenant).catch(() => null)
  ])
  const products = productsFor(
    x.words,
    catalog.map((p) => p.title)
  )
  const currency = history?.history.currency
  const result = await (deps.ai ?? chatAi)(
    {
      tenantId: tenant,
      purpose: 'copy',
      callerKey: 'segment-describe',
      request: {
        prompt: {
          key: 'segment-describe',
          version: segmentDescribePromptVersion
        },
        system: segmentDescribeInstructions,
        user: JSON.stringify({
          description: x.words,
          channel: x.channel,
          today: localDateTime(deps.now?.() ?? new Date(), timezone).slice(
            0,
            10
          ),
          currency: currency ?? null,
          products
        }),
        maxOutputTokens: 8000,
        temperature: 0,
        reasoningEffort: 'medium',
        responseKind: 'json',
        schema: segmentDescribeOutput
      }
    },
    {
      ledger: new SupabaseBudgetLedger(db),
      timeoutMs: 45_000,
      check: segmentCheck
    }
  )
  if (!result.ok)
    throw new SegmentProblem(
      result.code === 'cap_reached'
        ? 'There are not enough GROS credits for this. Check Credits in Settings.'
        : 'GROS could not read that just now. Try again.'
    )
  if (result.provider === 'fake')
    throw new SegmentProblem('GROS’s AI is not connected here.')
  const proposal = proposeSegment(result.content, x.channel, products, currency)
  if ('error' in proposal) throw new SegmentProblem(proposal.error)
  return { proposal }
}

async function create(
  ctx: ClientRequestContext,
  db: Db,
  client: KlaviyoClient,
  x: {
    channel: 'email' | 'sms'
    words: string
    segment: SegmentDefinition
  },
  campaignExclusions = false
): Promise<SegmentAnswer> {
  if (!client.createDescribedSegment)
    throw new SegmentProblem('Connect live Klaviyo first.')
  // What he saw comes back from the browser: GROS's own rule is set again.
  const checked = checkSegment(safeSegment(x.segment, x.channel))
  if (!checked.ok)
    throw new SegmentProblem('Describe this segment again, then make it.')
  // Saved after Klaviyo made it: a list too long to save is refused first.
  if (JSON.stringify(checked.segment).length > 18_000)
    throw new SegmentProblem(
      'That names too many products. Name fewer, or describe people by their orders.'
    )
  const deadline = Date.now() + 20_000
  const metrics = await findStoreMetrics(client, () => Date.now() < deadline)
  const missing = missingMetrics(
    checked.segment,
    Object.entries(metricNames).flatMap(([key, name]) =>
      metrics[key as keyof typeof metricNames] ? [name] : []
    )
  )
  if (missing.length)
    throw new SegmentProblem(
      `Your Klaviyo has no “${missing.join('” or “')}” data yet, so it cannot find these people.`
    )
  const candidates = await existingAudiences(client, deadline)
  const input = {
    channel: x.channel,
    segment: checked.segment,
    metrics,
    timezone: ctx.timezone
  }
  const found = matchAudience(input, candidates)
  const match = found?.excluded?.length && !campaignExclusions ? null : found
  const name = checked.segment.name
  // Same rules win regardless of their name. Only name collisions need a suffix.
  const names = new Set(candidates.map((s) => s.attributes.name))
  let label = match?.label ?? name
  for (let n = 2; !match && names.has(label); n++)
    label = `${name.slice(0, 55)} ${n}`
  const id =
    match?.id ??
    createdRow.parse(
      await client.createDescribedSegment({
        ...input,
        segment: { ...checked.segment, name: label }
      })
    ).data.id
  const saved = await madeDb(db).rpc('save_described_segment', {
    t: ctx.tenantId,
    actor: ctx.userId,
    p_segment: id,
    p_name: (
      candidates.find((s) => s.id === id)?.attributes.name ?? label
    ).slice(0, 60),
    p_channel: x.channel,
    p_description: x.words,
    p_definition: (match?.excluded
      ? {
          ...checked.segment,
          include: checked.segment.include.filter(
            (rule) => rule.kind !== 'not_purchased'
          ),
          exclude: []
        }
      : checked.segment) as unknown as Json
  })
  if (saved.error)
    throw new SegmentProblem(
      'The audience could not be saved in GROS. Try again: GROS checks existing audiences first.'
    )
  return {
    made: {
      id,
      label,
      ...(match?.excluded ? { excluded: match.excluded } : {})
    }
  }
}

/**
 * SEG-DESCRIBE-001: the owner describes who an email is for, reads the
 * rules GROS heard, and has the segment made in his Klaviyo. `db` is the
 * service client; the workspace comes from the session, never the request.
 */
export async function segmentCall(
  raw: unknown,
  ctx: ClientRequestContext,
  db: Db,
  deps: SegmentDeps = {}
): Promise<SegmentAnswer> {
  const x = segmentRequest.parse(raw)
  if (ctx.tenantRole !== 'owner')
    throw new SegmentProblem('Only the workspace owner can make segments.')
  if (x.op === 'describe')
    return describe(ctx.tenantId, ctx.timezone, db, x, deps)
  if (x.op === 'propose') {
    const answer = await describe(ctx.tenantId, ctx.timezone, db, x, deps)
    if (!('proposal' in answer))
      throw new SegmentProblem('Describe this audience again.')
    const proposal = { words: x.words, segment: answer.proposal.segment }
    let match: ReturnType<typeof matchAudience> = null
    let people: number | null = null
    try {
      const client = await (deps.connect ?? liveSource(db).client)(ctx.tenantId)
      if (client) {
        const deadline = Date.now() + 15000
        const metrics = await findStoreMetrics(
          client,
          () => Date.now() < deadline
        )
        match = matchAudience(
          {
            channel: x.channel,
            segment: proposal.segment,
            metrics,
            timezone: ctx.timezone
          },
          await existingAudiences(client, deadline)
        )
        // A base count minus an exclusion count is not verified membership.
        if (match && !match.excluded?.length) {
          const counted = await client.get(
            segmentCheckPath(match.id),
            'segments:read'
          )
          const fresh = z
            .object({
              data: z.object({
                id: z.literal(match.id),
                attributes: z.object({
                  definition: z.unknown(),
                  is_processing: z.literal(false)
                })
              })
            })
            .safeParse(counted)
          // Count only the exact requested membership, with eligibility, on
          // the same fresh response. Broader base counts are not estimates.
          if (
            fresh.success &&
            sameAudienceRules(
              fresh.data.data.attributes.definition,
              describedSegmentBody({
                channel: x.channel,
                segment: proposal.segment,
                metrics,
                timezone: ctx.timezone
              }).data.attributes.definition
            )
          )
            people = segmentPeople(counted)
        }
      }
    } catch {
      /* Keep a proposal when the account cannot be verified; creation fails closed. */
    }
    return {
      proposal: answer.proposal,
      proposed: {
        id: match?.id ?? proposedAudienceId,
        label: match?.label ?? proposal.segment.name,
        ...(match?.excluded ? { excluded: match.excluded } : {}),
        proposal,
        people
      }
    }
  }
  const client = await (deps.connect ?? liveSource(db).client)(ctx.tenantId)
  if (!client) throw new SegmentProblem('Connect live Klaviyo first.')
  if (x.op === 'people')
    return {
      people: segmentPeople(
        await client.get(segmentCheckPath(x.id), 'segments:read')
      )
    }
  return create(ctx, db, client, x)
}

/** Only called after the setup service authenticates an owner-confirmed build.
 * Preview/save/letter operations never call this function. No browser-supplied
 * match, count or provider id is trusted: re-read the account and match rules. */
export async function prepareCampaignAudience(
  ctx: ClientRequestContext,
  db: Db,
  raw: AudienceProposal,
  deps: SegmentDeps = {}
): Promise<MadeSegment> {
  if (ctx.tenantRole !== 'owner')
    throw new SegmentProblem('Only the workspace owner can prepare audiences.')
  const proposal = audienceProposal.parse(raw)
  const client = await (deps.connect ?? liveSource(db).client)(ctx.tenantId)
  if (!client) throw new SegmentProblem('Connect live Klaviyo first.')
  const answer = await create(
    ctx,
    db,
    client,
    {
      ...proposal,
      channel: 'email'
    },
    true
  )
  if (!('made' in answer))
    throw new SegmentProblem('The audience could not be prepared.')
  return { ...answer.made, label: proposal.segment.name }
}
