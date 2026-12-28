import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { ClientRequestContext } from '@/features/auth/domain/types'
import { klaviyoMode } from '@/features/connections/live-klaviyo'
import { originalPreviewHtml } from '@/features/inbox/original-preview-html'
import { liveKlaviyoClient } from '@/features/popups/lists'
import { getServerEnvironment } from '@/lib/env/server'
import { logger } from '@/lib/logger'
import {
  KlaviyoError,
  klaviyoClient,
  type KlaviyoClient
} from '@/lib/providers/klaviyo/client'
import {
  fromStorePlatform,
  metricSourceRank
} from '@/lib/providers/klaviyo/catalog'
import {
  isFlowId,
  readFlowDefinition,
  readLastEvent,
  readMetricNames,
  type FlowDefinition,
  type NamedMetric
} from '@/lib/providers/klaviyo/flow-definitions'
import {
  readFlows,
  readMessageBodies,
  type Flow
} from '@/lib/providers/klaviyo/history'
import {
  readFlowTotals,
  type FlowRange
} from '@/lib/providers/klaviyo/flow-totals'
import { recordedFlowsTransport } from '@/lib/providers/klaviyo/recorded-flows'
import type { Database } from '@/lib/supabase/database.types'
import { createClient } from '@/lib/supabase/server'
import { journeyMap, signalOf, type FlowCard, type JourneyMap } from './map'
import { liveFlows, type LiveFlows } from './live'
import type { Message } from './sequence'

/**
 * FLOW-101: reads the store's flows and events from Klaviyo for the member
 * looking. Read only: the write lock stays on and nothing here can write.
 * What was read is remembered for ten minutes per store, and two views at
 * once share one read: Klaviyo allows about 60 of these a minute.
 */

export type ReadProblem =
  | { state: 'not_connected' }
  | { state: 'reconnect' }
  | { state: 'unavailable'; reason: string; retry: boolean }
export type Opened = {
  state: 'open'
  client: KlaviyoClient
  sample: boolean
  /** Changes when the store connects again, maybe to another account. */
  since: string
  /** The Klaviyo account's; null when it is not known. */
  currency: string | null
}

export const memoryMs = 10 * 60_000
export const holesMs = 2 * 60_000
/** Klaviyo allows few of these a second; more flows than this wait. */
export const maxFlows = 40
/** 50 flows a page: only a store with more than 500 has a cut list. */
const maxListPages = 10
const together = 3
const budgetMs = 25_000

function problem(error: unknown): ReadProblem {
  const kind = error instanceof KlaviyoError ? error.kind : 'unknown'
  logger.warn('journey.read_failed', {
    kind,
    ...(error instanceof KlaviyoError
      ? {
          endpoint: error.details.endpoint,
          status: error.details.status,
          code: error.details.code
        }
      : {})
  })
  switch (kind) {
    case 'bad_key':
      return { state: 'reconnect' }
    case 'missing_scope':
      return {
        state: 'unavailable',
        reason:
          'Your Klaviyo key cannot read flows. Give it read access to Flows, Metrics and Events in Klaviyo.',
        retry: false
      }
    case 'rate_limited':
      return {
        state: 'unavailable',
        reason: 'Klaviyo asked GROS to slow down. Try again in a minute.',
        retry: true
      }
    default:
      return {
        state: 'unavailable',
        reason: 'Klaviyo did not answer just now.',
        retry: true
      }
  }
}

const sampleClient = (): Opened => ({
  state: 'open',
  sample: true,
  since: '',
  currency: 'USD',
  // Not a key: the recorded answers never look at it.
  client: klaviyoClient(`pk_${'0'.repeat(34)}`, {
    transport: recordedFlowsTransport(() => new Date())
  })
})

/** The store's Klaviyo, or why it cannot be read. */
export async function open(
  context: ClientRequestContext
): Promise<Opened | ReadProblem> {
  const env = getServerEnvironment()
  const db: SupabaseClient<Database> | null = await createClient()
  if (env.AUTH_MODE === 'demo' || (!db && env.ADAPTER_MODE !== 'real'))
    return sampleClient()
  if (!db)
    return {
      state: 'unavailable',
      reason: 'Your connections could not be read.',
      retry: true
    }
  const { data, error } = await db
    .from('workspace_connections')
    .select('mode,status,updated_at,account_currency')
    .eq('tenant_id', context.tenantId)
    .eq('provider', 'klaviyo')
    .maybeSingle()
  if (error)
    return {
      state: 'unavailable',
      reason: 'Your connections could not be read.',
      retry: true
    }
  if (data?.status === 'expired' || data?.status === 'error')
    return { state: 'reconnect' }
  if (data?.status !== 'connected') return { state: 'not_connected' }
  if (data.mode !== 'live') return sampleClient()
  if (klaviyoMode() !== 'live')
    return {
      state: 'unavailable',
      reason: 'Reading live Klaviyo data is switched off for GROS right now.',
      retry: false
    }
  const live = await liveKlaviyoClient(db, context.tenantId)
  return 'error' in live
    ? { state: 'unavailable', reason: live.error, retry: true }
    : {
        state: 'open',
        client: live.client,
        sample: false,
        since: data.updated_at,
        currency: data.account_currency ?? null
      }
}

const pause = (ms: number) => new Promise((done) => setTimeout(done, ms))

/** One read, waiting out Klaviyo's short "too many at once" a few times. */
export async function patient<T>(
  read: () => Promise<T>,
  until: number
): Promise<T> {
  for (let tries = 0; ; tries++) {
    try {
      return await read()
    } catch (error) {
      const wait =
        error instanceof KlaviyoError && error.kind === 'rate_limited'
          ? (error.details.retryAfterSeconds ?? 60) * 1000
          : Infinity
      if (tries >= 4 || Date.now() + wait > until) throw error
      await pause(wait)
    }
  }
}

/** Runs `work` over `items`, a few at a time, in order of `items`. */
async function each<T>(items: T[], work: (item: T) => Promise<void>) {
  const queue = [...items]
  await Promise.all(
    Array.from({ length: together }, async () => {
      for (let item = queue.shift(); item !== undefined; item = queue.shift())
        await work(item)
    })
  )
}

const statusRank = (f: Flow) =>
  f.status === 'live' ? 0 : f.status === 'manual' ? 1 : 2

export type JourneyRead = JourneyMap & {
  /** Flows Klaviyo did not give us in full, said plainly on the page. */
  unread: Pick<FlowCard, 'id' | 'name' | 'status'>[]
  /** Klaviyo gave its whole list of flows, each with its status. */
  listed: boolean
  /** An answer is missing that Klaviyo may give if asked again soon. */
  failed: boolean
  /** Every flow was read and every event is known: an empty place is empty. */
  complete: boolean
}

/** How a store's flows and event names are read: remembered, or straight. */
type Source = {
  flow: (id: string) => Promise<FlowDefinition>
  metrics: (more: () => boolean) => ReturnType<typeof readMetricNames>
}
const straight = (client: KlaviyoClient): Source => ({
  flow: (id) => readFlowDefinition(client, id),
  metrics: (more) => readMetricNames(client, more)
})

export async function readJourney(
  client: KlaviyoClient,
  now = new Date(),
  source = straight(client)
): Promise<JourneyRead> {
  const until = Date.now() + budgetMs
  const more = () => Date.now() < until
  const [listed, metrics] = await Promise.all([
    patient(() => readFlows(client, more, maxListPages), until),
    patient(() => source.metrics(more), until)
  ])
  const ordered = [...listed.records].sort(
    (a, b) => statusRank(a) - statusRank(b)
  )
  const definitions = new Map<string, FlowDefinition>()
  const lastEvents = new Map<string, string | null>()
  /** One missing answer does not fail the page; it is counted as unread. */
  const quietly = () => {
    let stopped = false
    return async (read: () => Promise<void>) => {
      if (stopped || !more()) return
      try {
        await patient(read, until)
      } catch (error) {
        const kind = error instanceof KlaviyoError ? error.kind : null
        // A key that stopped working fails the page.
        if (kind === 'bad_key') throw error
        // Asked to wait longer than we can: the rest would be refused too.
        if (kind === 'rate_limited' || kind === 'missing_scope') stopped = true
      }
    }
  }
  const readFlow = quietly()
  const readEvent = quietly()
  await Promise.all([
    each(ordered.slice(0, maxFlows), (f) =>
      readFlow(async () => {
        definitions.set(f.id, await source.flow(f.id))
      })
    ),
    each(
      metrics.records.filter((m) => signalOf(m)),
      (m) =>
        readEvent(async () => {
          lastEvents.set(m.id, await readLastEvent(client, m.id))
        })
    )
  ])
  const unread: JourneyRead['unread'] = ordered
    .filter((f) => !definitions.has(f.id))
    .map((f) => ({
      id: f.id,
      name: f.name,
      status: f.status === 'live' || f.status === 'manual' ? f.status : 'draft'
    }))
  const all = listed.complete && listed.skipped === 0
  const metricsComplete = metrics.complete && metrics.skipped === 0
  return {
    ...journeyMap({
      flows: [...definitions.values()],
      metrics: metrics.records,
      metricsComplete,
      lastEvents,
      now
    }),
    unread,
    listed: all,
    complete: metricsComplete && !unread.length && all,
    // Any hole is asked again soon, also a list that was cut.
    failed:
      !all ||
      !metricsComplete ||
      ordered.slice(0, maxFlows).some((f) => !definitions.has(f.id)) ||
      metrics.records.some((m) => signalOf(m) && !lastEvents.has(m.id))
  }
}

const memory = new Map<
  string,
  {
    asked: number
    /** When its answer came; null while it is under way. */
    done: number | null
    until: number
    value: Promise<unknown>
  }
>()
/** For tests. */
export const forgetJourneys = () => memory.clear()

/**
 * GROS just turned a flow of this store on or off: what was read before is
 * no longer true. The numbers and event names did not change.
 */
export function forgetFlows(tenantId: string) {
  for (const key of memory.keys())
    if (key.startsWith(`${tenantId}:`) && /:(journey|flow:[^:]+)$/.test(key))
      memory.delete(key)
}

/** One read per key at a time; its answer is kept for `keepMs`, a failure never. */
export function remember<T>(
  key: string,
  read: () => Promise<T>,
  keepMs: (value: T) => number
): Promise<T> {
  const known = memory.get(key)
  if (known && Date.now() < known.until) return known.value as Promise<T>
  if (memory.size > 2000) memory.clear()
  const entry = {
    asked: Date.now(),
    done: null as number | null,
    until: Infinity,
    value: read()
  }
  memory.set(key, entry)
  entry.value.then(
    (value) => {
      entry.done = Date.now()
      entry.until = entry.done + keepMs(value)
    },
    () => {
      if (memory.get(key) === entry) memory.delete(key)
    }
  )
  return entry.value
}

/** The store and its connection: another store or account never shares. */
export const storeKey = (context: ClientRequestContext, opened: Opened) =>
  `${context.tenantId}:${opened.sample}:${opened.since}`

const remembered = (client: KlaviyoClient, store: string): Source => {
  const read = straight(client)
  return {
    flow: (id) =>
      remember(
        `${store}:flow:${id}`,
        () => read.flow(id),
        () => memoryMs
      ),
    metrics: (more) =>
      remember(
        `${store}:metrics`,
        () => read.metrics(more),
        (names) => (names.complete && names.skipped === 0 ? memoryMs : holesMs)
      )
  }
}

export type JourneyView =
  ReadProblem | { state: 'ready'; sample: boolean; journey: JourneyRead }

export async function journeyView(
  context: ClientRequestContext
): Promise<JourneyView> {
  // The connection is checked on every view, so a disconnected store never
  // shows what was remembered.
  const opened = await open(context)
  if (opened.state !== 'open') return opened
  const store = storeKey(context, opened)
  try {
    const journey = await remember(
      `${store}:journey`,
      () =>
        readJourney(
          opened.client,
          new Date(),
          remembered(opened.client, store)
        ),
      // A read with holes is asked again soon, not on every view.
      (read) => (read.failed ? holesMs : memoryMs)
    )
    return { state: 'ready', sample: opened.sample, journey }
  } catch (error) {
    return problem(error)
  }
}

/** A read this fresh is not asked again, however often Check now is clicked. */
const freshMs = 20_000
/** The owner asked to look again: the event names and events are read anew. */
export async function checkJourney(
  context: ClientRequestContext
): Promise<JourneyView> {
  const opened = await open(context)
  if (opened.state !== 'open') return opened
  const store = storeKey(context, opened)
  const journey = `${store}:journey`
  const metrics = `${store}:metrics`
  // A read still under way is shared, not started twice.
  await memory.get(journey)?.value.catch(() => null)
  const read = memory.get(journey)
  const names = memory.get(metrics)
  const now = Date.now()
  const fresh =
    read &&
    read.done !== null &&
    now - read.done < freshMs &&
    // The event names it was made from were fresh then too.
    (!names || names.done === null || read.asked - names.done < freshMs)
  if (!fresh) {
    if (read?.done !== null) memory.delete(journey)
    if (names?.done !== null) memory.delete(metrics)
  }
  return journeyView(context)
}

/** The store's own Placed Order; the same choice as the campaign results. */
const placedOrderOf = (metrics: NamedMetric[]) =>
  metrics
    .filter((m) => signalOf(m) === 'order')
    .sort((a, b) => metricSourceRank(a.from) - metricSourceRank(b.from))[0]
/** Klaviyo allows this question 225 times a day for the whole account. */
const totalsMs = 60 * 60_000
export type LiveView =
  | ReadProblem
  | {
      state: 'ready'
      sample: boolean
      live: LiveFlows
      currency: string | null
      /** What is missing, in plain words. */
      notes: string[]
      /** Asking again soon may help. */
      retry: boolean
    }

/** FLOW-106: the live flows and what they did in the last `range` days. */
export async function liveView(
  context: ClientRequestContext,
  range: FlowRange
): Promise<LiveView> {
  const opened = await open(context)
  if (opened.state !== 'open') return opened
  const view = await journeyView(context)
  if (view.state !== 'ready') return view
  const { journey, sample } = view
  const ready = (
    live: LiveFlows,
    note: string | null = null,
    retry = false
  ): LiveView => ({
    state: 'ready',
    sample,
    live,
    currency: opened.currency,
    notes: [
      ...(note ? [note] : []),
      ...(journey.listed
        ? []
        : ['Klaviyo did not list all your flows, so some may be missing here.'])
    ],
    retry: retry || !journey.listed
  })
  const bare = liveFlows(journey, null)
  // No live flow, no question.
  if (!bare.rows.length) return ready(bare)
  const store = storeKey(context, opened)
  const until = Date.now() + 10_000
  let counting = false
  try {
    const names = await patient(
      () => remembered(opened.client, store).metrics(() => Date.now() < until),
      until
    )
    const orders = placedOrderOf(names.records)
    // A list with holes cannot say there are no orders, nor that this is
    // the store's own order event.
    const whole = names.complete && names.skipped === 0
    if (!whole && !(orders && fromStorePlatform(orders.from)))
      return ready(
        bare,
        'No numbers right now. Klaviyo did not list all your events.',
        true
      )
    if (!orders)
      return ready(
        bare,
        'Klaviyo gets no orders from your store yet, so there are no sales to show.'
      )
    counting = true
    const totals = await remember(
      `${store}:totals:${orders.id}:${range}`,
      () =>
        patient(() => readFlowTotals(opened.client, orders.id, range), until),
      (read) => (read.complete && !read.unknown.size ? totalsMs : memoryMs)
    )
    if (!totals.complete)
      return ready(
        bare,
        'No numbers right now. Klaviyo did not give all of them.'
      )
    const live = liveFlows(journey, totals.flows, totals.unknown)
    return ready(
      live,
      live.total
        ? null
        : 'Klaviyo did not give every number, so there is no total right now.'
    )
  } catch (error) {
    const why = problem(error)
    if (why.state !== 'unavailable') return why
    // Two of these questions a minute, and 225 a day: say which one it is.
    const wait =
      error instanceof KlaviyoError && error.kind === 'rate_limited'
        ? (error.details.retryAfterSeconds ?? 60)
        : null
    return ready(
      bare,
      wait === null
        ? `No numbers right now. ${why.reason}`
        : wait > 120
          ? 'No numbers right now. Klaviyo has answered as often as it allows for today.'
          : counting
            ? 'No numbers right now. Klaviyo answers this twice a minute. Try again in a minute.'
            : 'No numbers right now. Klaviyo is busy. Try again in a minute.',
      why.retry && (wait ?? 0) <= 120
    )
  }
}

export type FlowView =
  | ReadProblem
  | { state: 'not_found' }
  | {
      state: 'ready'
      sample: boolean
      flow: FlowDefinition
      metrics: NamedMetric[]
      client: KlaviyoClient
    }

export async function flowView(
  context: ClientRequestContext,
  flowId: string
): Promise<FlowView> {
  if (!isFlowId(flowId)) return { state: 'not_found' }
  const opened = await open(context)
  if (opened.state !== 'open') return opened
  const until = Date.now() + 10_000
  const source = remembered(opened.client, storeKey(context, opened))
  try {
    const [flow, metrics] = await Promise.all([
      patient(() => source.flow(flowId), until),
      // Without the names a rule says "set in Klaviyo"; the flow still opens.
      patient(() => source.metrics(() => Date.now() < until), until).then(
        (r) => r.records,
        () => []
      )
    ])
    return {
      state: 'ready',
      sample: opened.sample,
      flow,
      metrics,
      client: opened.client
    }
  } catch (error) {
    if (
      error instanceof KlaviyoError &&
      error.kind === 'rejected' &&
      (error.details.status === 404 || error.details.status === 410)
    )
      return { state: 'not_found' }
    return problem(error)
  }
}

/** `cut`: longer than we read, so its end is not shown. */
export type Design = { html: string; cut: boolean } | { missing: string }

/** An email's own design, made safe to show; or why there is none. */
export async function emailDesign(
  client: KlaviyoClient,
  message: Message
): Promise<Design> {
  try {
    const read = await readMessageBodies(
      client,
      [{ id: message.id, templateId: message.templateId, channel: 'email' }],
      () => true
    )
    const body = read.records[0]
    if (body?.html.trim())
      return { html: originalPreviewHtml(body.html), cut: body.truncated }
    if (read.scopeMissing)
      return {
        missing:
          'Your Klaviyo key cannot read templates. Give it read access to Templates in Klaviyo.'
      }
    return {
      missing: body
        ? 'This email is plain text, so it has no design.'
        : 'Klaviyo did not give us this design.'
    }
  } catch {
    return { missing: 'Klaviyo did not give us this design. Try again soon.' }
  }
}
