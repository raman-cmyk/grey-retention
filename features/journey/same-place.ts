import {
  KlaviyoError,
  type KlaviyoClient
} from '@/lib/providers/klaviyo/client'
import { readFlowDefinition } from '@/lib/providers/klaviyo/flow-definitions'
import {
  canStillBe,
  ordersAtStart,
  overlaps,
  sharesItsStart,
  slotAfter,
  type Start
} from './map'
import { ordersFor, recipes, type FlowKind } from './recipes'
import { firstMessages } from './sequence'

/**
 * FLOW-110: whether another flow does the job of this one, so a reader would
 * get both. For most events one flow is enough, and any other flow the event
 * starts is in the way. An order, a list, a shipped order and a subscription
 * start several that belong together: thank you, next order, win back. There
 * the day of the first message says which, the way the Journey page places
 * them, so the flow is read in full. One path of a split is enough: the
 * people on it would get both. Right after an order, the flows are also told
 * apart by how many orders they ask for (FLOW-114), when both count the same
 * event: one purchase can reach Klaviyo twice, as order one here and as order
 * two there.
 */
const startOf = (kind: FlowKind): Start => recipes[kind].starts ?? 'list'

/** `unread`: GROS cannot tell, which is never taken as "no". */
type Verdict = 'same' | 'other' | 'unread'

async function verdictOf(
  client: KlaviyoClient,
  kind: FlowKind,
  flowId: string,
  /** The event that starts this flow; null: GROS cannot say. */
  metricId: string | null
): Promise<Verdict> {
  try {
    const flow = await readFlowDefinition(client, flowId)
    if (flow.empty) return 'other'
    const start = startOf(kind)
    const mine = ordersFor(kind)
    // Nobody has both one order and two.
    if (
      start === 'order' &&
      mine &&
      metricId &&
      flow.triggers[0]?.id === metricId &&
      !overlaps(mine, ordersAtStart(flow))
    )
      return 'other'
    // The three thank yous wait equally long.
    const slot = mine && start === 'order' ? 'order' : recipes[kind].slot
    const { hours, unclear } = firstMessages(flow)
    if (hours.some((h) => slotAfter(start, h) === slot)) return 'same'
    // Unknown only from a day that is past this flow's own: no matter.
    return unclear !== null && canStillBe(start, slot, unclear)
      ? 'unread'
      : 'other'
  } catch (error) {
    if (!(error instanceof KlaviyoError)) throw error
    // Deleted since it was listed.
    if (error.details.status === 404) return 'other'
    if (error.kind === 'invalid_response') return 'unread'
    throw error
  }
}

/** Flows read at once: Klaviyo takes three of these a second, 60 a minute. */
const together = 3
const secondMs = 1_100
/** Klaviyo said "too many": waited for this long at most, a few times. */
const longestPauseMs = 5_000
const sleep = (ms: number) => new Promise<void>((done) => setTimeout(done, ms))

/** Reads again after Klaviyo's "too many", when there is time for it. */
export async function patiently<T>(
  read: () => Promise<T>,
  fits: () => void,
  pause: (ms: number) => Promise<void> = sleep
): Promise<T> {
  for (let tries = 0; ; tries++)
    try {
      return await read()
    } catch (error) {
      const wait =
        error instanceof KlaviyoError && error.kind === 'rate_limited'
          ? (error.details.retryAfterSeconds ?? 1) * 1000
          : Infinity
      if (tries >= 3 || wait > longestPauseMs) throw error
      await pause(Math.max(wait, secondMs))
      fits()
    }
}

/**
 * The first of these flows that does the same job, and the first GROS
 * cannot tell of. Reads nothing when the start is not shared. `fits` stops
 * it when there is no time for more. Throws a KlaviyoError.
 */
export async function inTheWay<F extends { id: string }>(
  client: KlaviyoClient,
  kind: FlowKind,
  flows: F[],
  metricId: string | null,
  fits: () => void,
  pause: (ms: number) => Promise<void> = sleep
): Promise<{ same: F | null; unread: F | null }> {
  if (!sharesItsStart(startOf(kind)))
    return { same: flows[0] ?? null, unread: null }
  let unread: F | null = null
  for (let i = 0; i < flows.length; i += together) {
    if (i) await pause(secondMs)
    fits()
    const some = flows.slice(i, i + together)
    const verdicts = await Promise.all(
      some.map((f) =>
        patiently(() => verdictOf(client, kind, f.id, metricId), fits, pause)
      )
    )
    const same = some[verdicts.indexOf('same')]
    if (same) return { same, unread: null }
    unread ??= some[verdicts.indexOf('unread')] ?? null
  }
  return { same: null, unread }
}
