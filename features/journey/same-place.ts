import {
  KlaviyoError,
  type KlaviyoClient
} from '@/lib/providers/klaviyo/client'
import { readFlowDefinition } from '@/lib/providers/klaviyo/flow-definitions'
import { slotAfterOrder, startsFlows } from './map'
import { recipes, type FlowKind } from './recipes'
import { firstMessages } from './sequence'

/**
 * FLOW-110: whether another flow does the job of this one, so a reader would
 * get both. For most events one flow is enough, and any other flow the event
 * starts is in the way. An order starts several that belong together: thank
 * you, next order, win back. There the day of the first message says which,
 * the way the Journey page places them, so the flow is read in full. One
 * path of a split is enough: the people on it would get both.
 */
const sharesItsStart = (kind: FlowKind) => {
  const { starts } = recipes[kind]
  return starts !== null && startsFlows(starts) > 1
}

/** `unread`: GROS cannot tell, which is never taken as "no". */
type Verdict = 'same' | 'other' | 'unread'

async function verdictOf(
  client: KlaviyoClient,
  kind: FlowKind,
  flowId: string
): Promise<Verdict> {
  try {
    const { hours, unclear } = firstMessages(
      await readFlowDefinition(client, flowId)
    )
    if (hours.some((h) => slotAfterOrder(h) === recipes[kind].slot))
      return 'same'
    return unclear ? 'unread' : 'other'
  } catch (error) {
    if (!(error instanceof KlaviyoError)) throw error
    // Deleted since it was listed.
    if (error.details.status === 404) return 'other'
    if (error.kind === 'invalid_response') return 'unread'
    throw error
  }
}

/** Flows read at once: Klaviyo takes three of these a second. */
const together = 3

/**
 * The first of these flows that does the same job, and the first GROS
 * cannot tell of. Reads nothing when the start is not shared. `fits` stops
 * it when there is no time for more. Throws a KlaviyoError.
 */
export async function inTheWay<F extends { id: string }>(
  client: KlaviyoClient,
  kind: FlowKind,
  flows: F[],
  fits: () => void
): Promise<{ same: F | null; unread: F | null }> {
  if (!sharesItsStart(kind)) return { same: flows[0] ?? null, unread: null }
  let unread: F | null = null
  for (let i = 0; i < flows.length; i += together) {
    fits()
    const some = flows.slice(i, i + together)
    const verdicts = await Promise.all(
      some.map((f) => verdictOf(client, kind, f.id))
    )
    const same = some[verdicts.indexOf('same')]
    if (same) return { same, unread: null }
    unread ??= some[verdicts.indexOf('unread')] ?? null
  }
  return { same: null, unread }
}
