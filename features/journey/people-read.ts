import 'server-only'
import type { MorePages } from '@/lib/providers/klaviyo/catalog'
import {
  KlaviyoError,
  type KlaviyoClient
} from '@/lib/providers/klaviyo/client'
import { logger } from '@/lib/logger'
import {
  maxOrderPages,
  readCustomerEvents,
  readLongHistory
} from '@/lib/providers/klaviyo/customers'
import {
  readMetricNames,
  type NamedMetric
} from '@/lib/providers/klaviyo/flow-definitions'
import { signalOf, type SignalKey } from './map'
import { leftDays, signedUpDays, type JourneyEvents } from './people'

/** At most this many pages of 1,000 events for one event name. */
export const maxJourneyPages = 20
const subscriptionDays = 730
const dayMs = 86_400_000

const joins = (m: NamedMetric) =>
  /^subscribed to (list|email marketing|sms marketing)$/i.test(m.name) &&
  /^klaviyo$/i.test(m.from ?? '')

/** Coming back counts as subscribing, but starts no welcome flow. */
const cameBack = (m: NamedMetric) =>
  /\bsubscription ?(reactivated|resumed)\b/i.test(m.name)

/** All of it was read. Now and then an event has no customer; most must. */
export const readWhole = (read: {
  records: unknown[]
  complete: boolean
  skipped: number
}) => read.complete && read.skipped * 100 <= read.records.length

/**
 * FLOW-112: the events behind the group sizes on the Customer journey. Reads
 * only when they happened and whose they are (`events:read`, GET only). A
 * kind that fails, or that this store never sent to Klaviyo, is not complete:
 * nobody cancelled and "no such event" look the same from here.
 * `otherOrders`: order events the caller did not read (a second store).
 */
export async function readJourneyEvents(
  client: KlaviyoClient,
  now: number,
  more: MorePages,
  otherOrders: string[] = []
): Promise<JourneyEvents> {
  const unread = { events: [], complete: false }
  /** What was read, or that it is not known; never the end of the rest. */
  const kept = async <T>(read: () => Promise<T>, without: T): Promise<T> => {
    if (!more()) return without
    try {
      return await read()
    } catch (error) {
      if (!(error instanceof KlaviyoError)) throw error
      logger.warn('journey.people_read_failed', { kind: error.kind })
      return without
    }
  }
  const all = async (metrics: string[], days: number, long = false) => {
    const found: JourneyEvents['left'] = { events: [], complete: true }
    for (const metric of metrics) {
      if (!found.complete || !more()) return unread
      const since = new Date(now - days * dayMs)
      const read = long
        ? await readLongHistory(
            client,
            metric,
            since,
            now,
            [],
            maxOrderPages,
            more
          )
        : await readCustomerEvents(
            client,
            metric,
            since,
            [],
            maxJourneyPages,
            more
          )
      found.events.push(
        ...read.records.map(({ profile, at }) => ({ profile, at }))
      )
      found.complete = readWhole(read)
    }
    return found
  }
  const orders = otherOrders.length
    ? await kept(() => all(otherOrders, subscriptionDays, true), unread)
    : { events: [], complete: true }
  const names = await kept(() => readMetricNames(client, more), null)
  /** `also`: more of the same, never enough on its own. */
  const events = async (
    mine: (m: NamedMetric) => boolean,
    days: number,
    also: (m: NamedMetric) => boolean = () => false
  ) => {
    if (!names?.complete || names.skipped) return unread
    const metrics = names.records
      .filter((m) => mine(m) || also(m))
      .map((m) => m.id)
    return names.records.some(mine)
      ? kept(() => all(metrics, days), unread)
      : unread
  }
  const signal =
    (...keys: SignalKey[]) =>
    (m: NamedMetric) =>
      keys.some((key) => key === signalOf(m))
  const [subStarted, subEnded, left, signedUp] = await Promise.all([
    events(signal('subStarted'), subscriptionDays, cameBack),
    events(signal('subCancelled'), subscriptionDays),
    events(signal('checkout', 'cart'), leftDays),
    events(joins, signedUpDays)
  ])
  return { orders, subStarted, subEnded, left, signedUp }
}
