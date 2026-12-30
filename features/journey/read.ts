import 'server-only'
import { cache } from 'react'
import { after } from 'next/server'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { ClientRequestContext } from '@/features/auth/domain/types'
import { klaviyoMode } from '@/features/connections/live-klaviyo'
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
import { readFlows, type Flow } from '@/lib/providers/klaviyo/history'
import {
  readFlowTotals,
  type FlowRange,
  type FlowTotal,
  type FlowTotals
} from '@/lib/providers/klaviyo/flow-totals'
import { recordedFlowsTransport } from '@/lib/providers/klaviyo/recorded-flows'
import type { Database } from '@/lib/supabase/database.types'
import { createClient } from '@/lib/supabase/server'
import { journeyMap, signalOf, type FlowCard, type JourneyMap } from './map'
import { claimRead, forgetRead, keepRead, keptRead } from './kept-reads'
import { liveFlows, type LiveFlows } from './live'

/**
 * FLOW-101: reads the store's flows and events from Klaviyo for the member
 * looking. Read only: the write lock stays on and nothing here can write.
 * What was read is remembered for ten minutes per store, and two views at
 * once share one read: Klaviyo allows about 60 of these a minute.
 * FLOW-SPEED-001: the last read is also kept in the database. A page shows it
 * at once, and a new read happens after the page is sent.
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
const dayMs = 24 * 60 * 60_000
/** A kept read older than this is not shown: the page waits for Klaviyo. */
const oldestMs = 7 * dayMs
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

/** The store's Klaviyo, or why it cannot be read. Asked once per page. */
export const open = cache(async function open(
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
})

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

/** What Klaviyo said, before it is placed on the journey. Kept: see `shape`. */
export type JourneyParts = {
  flows: FlowDefinition[]
  metrics: NamedMetric[]
  metricsComplete: boolean
  lastEvents: Map<string, string | null>
  unread: JourneyRead['unread']
  listed: boolean
  failed: boolean
}

export async function readJourney(
  client: KlaviyoClient,
  now = new Date(),
  source = straight(client)
): Promise<JourneyRead> {
  return placed(await readParts(client, source), now)
}

const placed = (parts: JourneyParts, now: Date): JourneyRead => ({
  ...journeyMap({
    flows: parts.flows,
    metrics: parts.metrics,
    metricsComplete: parts.metricsComplete,
    lastEvents: parts.lastEvents,
    now
  }),
  unread: parts.unread,
  listed: parts.listed,
  complete: parts.metricsComplete && !parts.unread.length && parts.listed,
  failed: parts.failed
})

async function readParts(
  client: KlaviyoClient,
  source: Source
): Promise<JourneyParts> {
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
    flows: [...definitions.values()],
    metrics: metrics.records,
    metricsComplete,
    lastEvents,
    unread,
    listed: all,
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
export const forgetJourneys = () => {
  memory.clear()
  refused.clear()
}

/**
 * GROS just turned a flow of this store on or off: what was read before is
 * no longer true. The numbers and event names did not change.
 */
export async function forgetFlows(tenantId: string) {
  for (const key of memory.keys())
    if (key.startsWith(`${tenantId}:`) && /:(journey|flow:[^:]+)$/.test(key))
      memory.delete(key)
  await forgetRead(tenantId, 'journey')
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

export type Recalled<T> = {
  value: T
  /** Shown from an older read while a new one is made after the page. */
  updating: boolean
  /** When Klaviyo said it; null when it was read just now. */
  at: number | null
}

/**
 * FLOW-SPEED-001: what was read last, at once: from this server's memory or
 * the copy in the database. An old copy is shown and read again after the
 * page is sent; only a store without one waits for Klaviyo.
 */
export async function recall<T>(
  tenantId: string,
  store: string,
  name: string,
  /** `used`: a part of it was asked for earlier, at this time. */
  read: (used: (asked: number) => void) => Promise<T>,
  options: {
    keepMs: (value: T) => number
    /** Klaviyo gave all of it: never replaced by one with holes. */
    whole?: (value: T) => boolean
    /** False: a sample is never kept. */
    keep: boolean
    /** For a decision, not a view: no older copy. */
    fresh?: boolean
  }
): Promise<Recalled<T>> {
  const { keepMs, whole = () => true, keep, fresh = false } = options
  const key = `${store}:${name}`
  /** `behind` a page: the page shows the kept copy, so holes are no gain. */
  const load = (behind: boolean) => {
    let outcome: string | null = null
    return remember(
      key,
      async () => {
        let begun = Date.now()
        const value = await read((asked) => {
          begun = Math.min(begun, asked)
        })
        if (keep)
          outcome = await keepRead(tenantId, store, name, {
            value,
            whole: whole(value),
            begun
          })
        return value
      },
      (value) =>
        // A later read, or a flow that was turned on, is known elsewhere.
        outcome === 'older' || (behind && outcome === 'partial')
          ? 0
          : keepMs(value)
    )
  }
  const straightFrom = async (): Promise<Recalled<T>> => ({
    value: await load(false),
    updating: false,
    at: null
  })
  const known = memory.get(key)
  if (!keep || fresh || (known?.done != null && Date.now() < known.until))
    return straightFrom()
  const kept = await keptRead<T>(tenantId, store, name)
  const age = kept ? Date.now() - kept.at : Infinity
  if (!kept || age > oldestMs) return straightFrom()
  if (age < keepMs(kept.value))
    return { value: kept.value, updating: false, at: kept.at }
  after(async () => {
    // Another server, or an earlier view, may be reading it already.
    if (!(await claimRead(tenantId, store, name, kept.at))) return
    try {
      await load(true)
    } catch (error) {
      const why = problem(error)
      // The key stopped working: the next view reads, and says so.
      if (
        why.state === 'reconnect' ||
        (why.state === 'unavailable' && !why.retry)
      )
        await forgetRead(tenantId, name)
    }
  })
  return { value: kept.value, updating: true, at: kept.at }
}

/** The store and its connection: another store or account never shares. */
export const storeOf = (tenantId: string, sample: boolean, since: string) =>
  `${tenantId}:${sample}:${since}`
export const storeKey = (context: ClientRequestContext, opened: Opened) =>
  storeOf(context.tenantId, opened.sample, opened.since)

const remembered = (
  client: KlaviyoClient,
  store: string,
  used: (asked: number) => void = () => {}
): Source => {
  const read = straight(client)
  return {
    flow: (id) => {
      const key = `${store}:flow:${id}`
      const flow = remember(
        key,
        () => read.flow(id),
        () => memoryMs
      )
      used(memory.get(key)?.asked ?? Date.now())
      return flow
    },
    metrics: (more) =>
      remember(
        `${store}:metrics`,
        () => read.metrics(more),
        (names) => (names.complete && names.skipped === 0 ? memoryMs : holesMs)
      )
  }
}

export type JourneyView =
  | ReadProblem
  | {
      state: 'ready'
      sample: boolean
      journey: JourneyRead
      /** Older than ten minutes; a new read is on its way. */
      updating?: boolean
      at?: number | null
    }

const journeyParts = (
  context: ClientRequestContext,
  opened: Opened,
  fresh = false
) => {
  const store = storeKey(context, opened)
  return recall<JourneyParts>(
    context.tenantId,
    store,
    'journey',
    (used) => readParts(opened.client, remembered(opened.client, store, used)),
    {
      // A read with holes is asked again soon, not on every view.
      keepMs: (read) => (read.failed ? holesMs : memoryMs),
      whole: (read) => !read.failed,
      keep: !opened.sample,
      fresh
    }
  )
}

/** `fresh`: for a decision (Build), never from an older copy. */
export async function journeyView(
  context: ClientRequestContext,
  { fresh = false }: { fresh?: boolean } = {}
): Promise<JourneyView> {
  // The connection is checked on every view, so a disconnected store never
  // shows what was remembered.
  const opened = await open(context)
  if (opened.state !== 'open') return opened
  try {
    const { value, updating, at } = await journeyParts(context, opened, fresh)
    return {
      state: 'ready',
      sample: opened.sample,
      journey: placed(value, new Date()),
      updating,
      at
    }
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
  return journeyView(context, { fresh: true })
}

/** The store's own Placed Order; the same choice as the campaign results. */
const placedOrderOf = (metrics: NamedMetric[]) =>
  metrics
    .filter((m) => signalOf(m) === 'order')
    .sort((a, b) => metricSourceRank(a.from) - metricSourceRank(b.from))[0]
/** The event the sales are counted by, or why there is none to count. */
export function ordersOf({
  metrics,
  metricsComplete
}: Pick<JourneyParts, 'metrics' | 'metricsComplete'>):
  { orders: NamedMetric } | { note: string; retry: boolean } {
  const orders = placedOrderOf(metrics)
  // A list with holes cannot say there are no orders, nor that this is
  // the store's own order event.
  if (!metricsComplete && !(orders && fromStorePlatform(orders.from)))
    return {
      note: 'No numbers right now. Klaviyo did not list all your events.',
      retry: true
    }
  return orders
    ? { orders }
    : {
        note: 'Klaviyo gets no orders from your store yet, so there are no sales to show.',
        retry: false
      }
}
/** The name of the kept numbers. */
export const totalsName = (ordersId: string, range: FlowRange) =>
  `totals:${ordersId}:${range}`

/** Klaviyo allows this question 225 times a day for the whole account. */
const totalsMs = 60 * 60_000
export type LiveView =
  | ReadProblem
  | {
      state: 'ready'
      sample: boolean
      /** The same flows on the customer journey. */
      journey: JourneyRead
      live: LiveFlows
      currency: string | null
      /** What is missing, in plain words. */
      notes: string[]
      /** Asking again soon may help. */
      retry: boolean
      /** The page shows an older read; a new one is on its way. */
      updating: boolean
      /** When Klaviyo said the oldest part of it. */
      at: number | null
    }

/** FLOW-106: the live flows and what they did in the last `range` days. */
export async function liveView(
  context: ClientRequestContext,
  range: FlowRange
): Promise<LiveView> {
  const opened = await open(context)
  if (opened.state !== 'open') return opened
  let parts: Recalled<JourneyParts>
  try {
    parts = await journeyParts(context, opened)
  } catch (error) {
    return problem(error)
  }
  let { updating, at } = parts
  const { sample } = opened
  const journey = placed(parts.value, new Date())
  const ready = (
    live: LiveFlows,
    note: string | null = null,
    retry = false
  ): LiveView => ({
    state: 'ready',
    sample,
    journey,
    live,
    currency: opened.currency,
    notes: [
      ...(note ? [note] : []),
      ...(journey.listed
        ? []
        : ['Klaviyo did not list all your flows, so some may be missing here.'])
    ],
    retry: retry || !journey.listed,
    updating,
    at
  })
  const bare = liveFlows(journey, null)
  // No live flow, no question.
  if (!bare.rows.length) return ready(bare)
  const read = await totalsOf(context, opened, parts.value, range)
  if (read.state !== 'none' && read.state !== 'read') return read
  updating ||= read.updating
  if (read.at !== null) at = Math.min(at ?? read.at, read.at)
  if (read.state === 'none') return ready(bare, read.note, read.retry)
  const live = liveFlows(journey, read.totals.flows, read.totals.unknown)
  return ready(
    live,
    live.total
      ? null
      : 'Klaviyo did not give every number, so there is no total right now.'
  )
}

/** How old it is, and whether a new read follows the page. */
type Age = { updating: boolean; at: number | null }
type TotalsRead =
  | ReadProblem
  /** No numbers, and why in plain words. */
  | ({ state: 'none'; note: string; retry: boolean } & Age)
  | ({ state: 'read'; totals: FlowTotals } & Age)

/** Stores that asked too often, and until when: a step click asks no more. */
const refused = new Map<string, { until: number; error: unknown }>()

/** What every flow and message did; one question for the whole store. */
async function totalsOf(
  context: ClientRequestContext,
  opened: Opened,
  /** The store's event names, and whether Klaviyo gave all of them. */
  names: Pick<JourneyParts, 'metrics' | 'metricsComplete'>,
  range: FlowRange,
  /** The owner did not ask for the numbers: wait as long as Klaviyo says. */
  aside = false
): Promise<TotalsRead> {
  const none = (
    note: string,
    retry = false,
    age: Age = { updating: false, at: null }
  ): TotalsRead => ({ state: 'none', note, retry, ...age })
  const store = storeKey(context, opened)
  let counting = false
  try {
    const found = ordersOf(names)
    if (!('orders' in found)) return none(found.note, found.retry)
    const { orders } = found
    counting = true
    const { value, updating, at } = await recall<FlowTotals>(
      context.tenantId,
      store,
      totalsName(orders.id, range),
      () => {
        const no = refused.get(store)
        if (aside && no && Date.now() < no.until) throw no.error
        const last = Date.now() + 10_000
        return patient(
          () => readFlowTotals(opened.client, orders.id, range),
          last
        )
      },
      {
        keepMs: (read) =>
          // A copy from before FLOW-123 is read again behind the page.
          !read.messages
            ? 0
            : read.complete && !read.unknown.size
              ? totalsMs
              : memoryMs,
        whole: (read) => read.complete && !read.unknown.size,
        keep: !opened.sample
      }
    )
    return value.complete
      ? { state: 'read', totals: value, updating, at }
      : none('No numbers right now. Klaviyo did not give all of them.', false, {
          updating,
          at
        })
  } catch (error) {
    const why = problem(error)
    if (why.state !== 'unavailable') return why
    // Two of these questions a minute, and 225 a day: say which one it is.
    const wait =
      error instanceof KlaviyoError && error.kind === 'rate_limited'
        ? (error.details.retryAfterSeconds ?? 60)
        : null
    const known = refused.get(store)
    // Our own answer from here does not start the wait again.
    if (wait !== null && counting && known?.error !== error)
      refused.set(store, { until: Date.now() + wait * 1000, error })
    return none(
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

/** One flow's numbers, or why there are none. */
export type FlowResults =
  | ({ state: 'none'; note: string } & Age)
  | ({
      state: 'ready'
      total: FlowTotal
      /** By the message's own id; null: not known apart yet. */
      messages: Map<string, FlowTotal> | null
      currency: string | null
    } & Age)

const noResults = (
  note = 'No numbers right now.',
  age: Age = { updating: false, at: null }
): FlowResults => ({ state: 'none', note, ...age })

/** FLOW-123: what one flow and each of its messages did. Never throws: the
 * page is already on its way when this answers. */
export async function flowResults(
  context: ClientRequestContext,
  flowId: string,
  range: FlowRange
): Promise<FlowResults> {
  try {
    return await readResults(context, flowId, range)
  } catch (error) {
    problem(error)
    return noResults()
  }
}
async function readResults(
  context: ClientRequestContext,
  flowId: string,
  range: FlowRange
): Promise<FlowResults> {
  const opened = await open(context)
  if (opened.state !== 'open') return noResults()
  const store = storeKey(context, opened)
  const kept = opened.sample
    ? null
    : await keptRead<JourneyParts>(context.tenantId, store, 'journey')
  let names: Pick<JourneyParts, 'metrics' | 'metricsComplete'>
  if (kept?.value.metricsComplete && Date.now() - kept.at < dayMs)
    names = kept.value
  else {
    const until = Date.now() + 10_000
    names = await patient(
      () => remembered(opened.client, store).metrics(() => Date.now() < until),
      until
    ).then(
      (r) => ({
        metrics: r.records,
        metricsComplete: r.complete && r.skipped === 0
      }),
      () => ({ metrics: [], metricsComplete: false })
    )
  }
  const read = await totalsOf(context, opened, names, range, true)
  if (read.state !== 'read' && read.state !== 'none')
    return noResults('No numbers right now. Klaviyo did not answer.')
  const age = { updating: read.updating, at: read.at }
  if (read.state === 'none') return noResults(read.note, age)
  return flowOf(read.totals, flowId, opened.currency, age)
}

/** One flow out of the numbers of all. */
export function flowOf(
  { flows, unknown, messages }: FlowTotals,
  flowId: string,
  currency: string | null,
  age: Age
): FlowResults {
  if (unknown.has(flowId))
    return noResults(
      'No numbers right now. Klaviyo did not give all of them.',
      age
    )
  return {
    ...age,
    state: 'ready',
    // Klaviyo leaves out a flow that sent nothing in the range.
    total: flows.get(flowId) ?? { sent: 0, delivered: 0, clicked: 0, sales: 0 },
    messages: messages ?? null,
    currency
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
  const store = storeKey(context, opened)
  const source = remembered(opened.client, store)
  // FLOW-SPEED-001: a flow read minutes ago, and the event names, are kept.
  const kept = opened.sample
    ? null
    : await keptRead<JourneyParts>(context.tenantId, store, 'journey')
  const known =
    kept && Date.now() - kept.at < memoryMs
      ? kept.value.flows.find((f) => f.id === flowId)
      : undefined
  const names =
    kept && kept.value.metricsComplete && Date.now() - kept.at < dayMs
      ? kept.value.metrics
      : null
  /** Without the names a rule says "set in Klaviyo"; the flow still opens. */
  const ask = () =>
    patient(() => source.metrics(() => Date.now() < until), until).then(
      (r) => r.records,
      () => []
    )
  try {
    const [flow, read] = await Promise.all([
      known ?? patient(() => source.flow(flowId), until),
      names ?? ask()
    ])
    // It may start with an event that is newer than the kept names.
    const start = flow.triggers.find((t) => t.type === 'metric')?.id
    const metrics =
      names && start && !read.some((m) => m.id === start) ? await ask() : read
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

/** FLOW-124: a flow as Klaviyo has it, or null. Never throws, as above. */
export const klaviyoFlow = (
  context: ClientRequestContext,
  flowId: string
): Promise<FlowDefinition | null> =>
  flowView(context, flowId).then(
    (view) => (view.state === 'ready' ? view.flow : null),
    (error) => {
      problem(error)
      return null
    }
  )

/** Home reads the flows of a store that has no copy yet, after the page. */
export async function keepFlowsReady(context: ClientRequestContext) {
  const opened = await open(context).catch(() => null)
  if (opened?.state !== 'open' || opened.sample) return
  after(async () => {
    const store = storeKey(context, opened)
    const kept = await keptRead(context.tenantId, store, 'journey')
    if (kept && Date.now() - kept.at < dayMs) return
    await journeyParts(context, opened, true).catch(problem)
  })
}
