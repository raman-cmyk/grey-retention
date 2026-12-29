import type { CustomerData, RawEvent } from '@/features/audiences/insights'
import type { StageKey } from './map'

/**
 * FLOW-112: how many people are in each group of the Customer journey,
 * worked out in code from the store's own events. Counts only: customer ids
 * stay in here. A number that cannot be known is null, never a guess.
 * Klaviyo does not know who visits without signing up, so Visitors has none.
 */

/** One kind of event of the last `days`; `complete`: all of them were read. */
export type JourneyEvents = {
  signedUp: { events: RawEvent[]; complete: boolean }
  left: { events: RawEvent[]; complete: boolean }
  subStarted: { events: RawEvent[]; complete: boolean }
  subEnded: { events: RawEvent[]; complete: boolean }
  /** Orders from a second source, beside the ones the insights use. */
  orders: { events: RawEvent[]; complete: boolean }
}
export const signedUpDays = 90
export const leftDays = 30

export type CountedStage = Exclude<StageKey, 'visitors'>
export type JourneyPeople = Record<CountedStage, number | null>

const dayMs = 86_400_000
/** The same days as the flows: Win back from 45, Last try from 180. */
const leavingDays = 45
const lostDays = 180

/** Each person's newest event. */
function newest(events: RawEvent[], now: number) {
  const last = new Map<string, number>()
  for (const { profile, at } of events)
    if (at <= now && at > (last.get(profile) ?? -Infinity))
      last.set(profile, at)
  return last
}

export function journeyPeople(
  data: Pick<CustomerData, 'now' | 'orders' | 'ordersComplete'>,
  read: JourneyEvents | null
): JourneyPeople {
  const { now } = data
  const people: JourneyPeople = {
    signedUp: null,
    left: null,
    first: null,
    repeat: null,
    subscribers: null,
    best: null,
    leaving: null,
    lost: null
  }
  if (read?.subStarted.complete && read.subEnded.complete) {
    const ended = newest(read.subEnded.events, now)
    people.subscribers = [...newest(read.subStarted.events, now)].filter(
      ([profile, at]) => at > (ended.get(profile) ?? -Infinity)
    ).length
  }
  // With older orders missing, a loyal customer would look like a new one.
  // And without any order Klaviyo may just not be getting them.
  if (!data.ordersComplete || !read?.orders.complete) return people
  const byPerson = new Map<string, number[]>()
  const count = ({ profile, at }: RawEvent) => {
    if (at > now) return
    const theirs = byPerson.get(profile)
    if (theirs) theirs.push(at)
    else byPerson.set(profile, [at])
  }
  data.orders.forEach(count)
  // Two apps may both report one order: the same person within a day.
  for (const order of read.orders.events)
    if (
      !byPerson
        .get(order.profile)
        ?.some((at) => Math.abs(at - order.at) < dayMs)
    )
      count(order)
  if (!byPerson.size) return people

  const lastOrder = newest([...data.orders, ...read.orders.events], now)
  const groups = { first: 0, repeat: 0, best: 0, leaving: 0, lost: 0 }
  // Everyone who ordered is in exactly one of these five.
  for (const [profile, at] of lastOrder) {
    const days = (now - at) / dayMs
    const orders = byPerson.get(profile)!.length
    groups[
      days >= lostDays
        ? 'lost'
        : days >= leavingDays
          ? 'leaving'
          : orders === 1
            ? 'first'
            : orders === 2
              ? 'repeat'
              : 'best'
    ]++
  }
  Object.assign(people, groups)

  if (read.signedUp.complete)
    people.signedUp = [...newest(read.signedUp.events, now).keys()].filter(
      (profile) => !lastOrder.has(profile)
    ).length
  if (read.left.complete)
    people.left = [...newest(read.left.events, now)].filter(
      ([profile, at]) => at > (lastOrder.get(profile) ?? -Infinity)
    ).length
  return people
}

/** Who a number counts, where the group itself says less than that. */
export const countedWho: Partial<Record<CountedStage, string>> = {
  signedUp: `Signed up in the last ${signedUpDays} days, no order yet`,
  left: `Left a cart or checkout in the last ${leftDays} days, no order since`,
  subscribers: 'Subscribed in the last two years and did not cancel',
  first: 'One order, in the last 45 days',
  repeat: 'Two orders, the last in the last 45 days',
  best: 'Three orders or more, the last in the last 45 days',
  leaving: 'Last order 45 to 180 days ago',
  lost: 'Last order 180 days to two years ago'
}

/** The group the owner last looked at, until the browser closes. */
export const lastStageCookie = 'gros-journey-stage'

/** 640, 2.4k, 13k: short enough for a circle. */
export const shortCount = (n: number) =>
  n < 1000
    ? String(n)
    : n < 9950
      ? `${(Math.round(n / 100) / 10).toFixed(1).replace(/\.0$/, '')}k`
      : n < 999_500
        ? `${Math.round(n / 1000)}k`
        : `${(Math.round(n / 100_000) / 10).toFixed(1).replace(/\.0$/, '')}M`
