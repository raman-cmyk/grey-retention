import 'server-only'
import { z } from 'zod'
import type { SupabaseClient } from '@supabase/supabase-js'
import { SupabaseBudgetLedger } from '@/features/ai/budget-ledger'
import { chatAi } from '@/features/ai/chat'
import type { ClientRequestContext } from '@/features/auth/domain/types'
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
import { describedSegmentBody } from '@/lib/providers/klaviyo/described-segment'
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
export type MadeSegment = { id: string; label: string }
export type SegmentAnswer =
  | { proposal: SegmentProposal }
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

/** A definition as Klaviyo gives it back equals the one it was sent. */
const canonical = (value: unknown): unknown =>
  Array.isArray(value)
    ? value.every((v) => typeof v === 'string')
      ? [...value].sort()
      : value.map(canonical)
    : typeof value === 'string' && /^\d{4}-\d\d-\d\dT/.test(value)
      ? new Date(value).getTime()
      : value && typeof value === 'object'
        ? Object.fromEntries(
            Object.entries(value)
              .filter(([, v]) => v !== null && !(Array.isArray(v) && !v.length))
              .sort(([a], [b]) => (a < b ? -1 : 1))
              .map(([k, v]) => [k, canonical(v)])
          )
        : value
const sameRules = (a: unknown, b: unknown) =>
  JSON.stringify(canonical(a)) === JSON.stringify(canonical(b))

const segmentId = z.string().regex(/^[A-Za-z0-9]{1,32}$/)
const createdRow = z.object({ data: z.object({ id: segmentId }) })
const namedRows = z.object({
  data: z.array(
    z.object({
      id: segmentId,
      attributes: z.object({
        name: z.string(),
        is_active: z.boolean().nullish(),
        definition: z.unknown()
      })
    })
  )
})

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
  }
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
  const { name } = checked.segment
  for (let n = 1; n <= 5; n++) {
    const segment = {
      ...checked.segment,
      name: n > 1 ? `${name} ${n}` : name
    }
    const input = {
      channel: x.channel,
      segment,
      metrics,
      timezone: ctx.timezone
    }
    // An earlier try whose answer was lost is found, never made twice.
    const named = namedRows.parse(
      await client.get(
        `/api/segments?filter=${encodeURIComponent(`equals(name,"${segment.name}")`)}&fields[segment]=name,definition,is_active`,
        'segments:read'
      )
    ).data
    const rules = describedSegmentBody(input).data.attributes.definition
    const same = named.find(
      (s) =>
        s.attributes.is_active !== false &&
        sameRules(s.attributes.definition, rules)
    )
    if (named.length && !same) continue
    const id =
      same?.id ??
      createdRow.parse(await client.createDescribedSegment(input)).data.id
    const saved = await madeDb(db).rpc('save_described_segment', {
      t: ctx.tenantId,
      actor: ctx.userId,
      p_segment: id,
      p_name: segment.name,
      p_channel: x.channel,
      p_description: x.words,
      p_definition: segment as unknown as Json
    })
    if (saved.error)
      throw new SegmentProblem(
        'Klaviyo made the segment, but GROS could not save it. Try again: GROS looks for that segment first.'
      )
    return { made: { id, label: segment.name } }
  }
  throw new SegmentProblem(
    `Klaviyo already has several segments named “${name}”. Describe it with another name.`
  )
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
