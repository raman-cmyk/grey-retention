import { sharesItsStart, slotSpan, type Start } from './map'
import { messagesOf, recipes, type FlowKind } from './recipes'
import { lasting } from './words'

export { lasting }

/**
 * FLOW-118: when the messages of a flow go out, and what the owner may
 * change about it. All times are minutes after the start of the flow.
 */
export type Timed = {
  position: number
  channel?: 'text'
  waitHours: number
  waitMinutes?: number
}
export const minutesOf = (m: Pick<Timed, 'waitHours' | 'waitMinutes'>) =>
  m.waitHours * 60 + (m.waitMinutes ?? 0)
/** What a page shows of a flow's times, to see that it is not an old page. */
export const seenOf = (messages: Timed[]) =>
  JSON.stringify(messages.map((m) => [m.position, minutesOf(m)]))
export const hour = 60
export const day = 24 * hour
const longest = 210 * day

/** When a message goes out, after "goes out": right away, after 2 days. */
export const goesOut = (minutes: number) =>
  minutes === 0 ? 'right away' : `after ${lasting(minutes)}`

/**
 * "Email 2" or "Text 1": its place among its own kind. `all` is in the
 * order the messages are sent; `position` is only a number (FLOW-121).
 */
export const messageName = (
  m: Pick<Timed, 'position' | 'channel'>,
  all: Pick<Timed, 'position' | 'channel'>[]
) =>
  `${m.channel === 'text' ? 'Text' : 'Email'} ${
    all
      .slice(0, all.findIndex((o) => o.position === m.position) + 1)
      .filter((o) => o.channel === m.channel).length
  }`

/** Klaviyo and the page both take six messages in one flow. */
export const mostMessages = 6

/**
 * Why these messages cannot be this flow, in the owner's words; null: they
 * can. `changed` is the place of the message the owner is moving, so a
 * clash is told from its side.
 */
export function timesProblem(
  kind: FlowKind,
  messages: Timed[],
  changed?: number
): string | null {
  const recipe = recipes[kind]
  const name = (m: Timed) => messageName(m, messages)
  if (!messages.some((m) => m.channel !== 'text'))
    return 'A flow keeps at least one email. To stop the whole flow, delete it.'
  if (messages.length > mostMessages)
    return `A flow has ${mostMessages} messages at most. Take one out first.`
  for (const [i, next] of messages.entries()) {
    const before = messages[i - 1]
    if (!before || minutesOf(next) > minutesOf(before)) continue
    return next.position === changed
      ? `${name(next)} has to go out later than ${name(before)}, which goes out ${goesOut(minutesOf(before))}. Choose a later time, or move ${name(before)} first.`
      : `${name(before)} has to go out before ${name(next)}, which goes out ${goesOut(minutesOf(next))}. Choose an earlier time, or move ${name(next)} first.`
  }
  const first = messages[0]!
  const last = messages.at(-1)!
  if (minutesOf(last) > longest)
    return `Klaviyo flows made by GROS wait 210 days at most, and ${name(last)} would go out ${goesOut(minutesOf(last))}.`
  if (recipe.restock && minutesOf(first) > 0)
    return 'This email goes out the moment the product is back in stock. It cannot wait.'
  // Klaviyo looks back 30 days at most for people another flow already has.
  if (recipe.recentStops.signals.length && minutesOf(last) >= 30 * day)
    return `Every message of this flow has to go out within 30 days, and ${name(last)} would go out ${goesOut(minutesOf(last))}.`
  // US carriers: one text about a cart, and only within 48 hours.
  if (recipe.slot === 'cart' || recipe.slot === 'checkout') {
    if (messages.filter((m) => m.channel === 'text').length > 1)
      return 'Phone companies in the US allow only one text about a cart. Keep one text in this flow, and use emails for the rest.'
    const late = messages.find(
      (m) => m.channel === 'text' && minutesOf(m) > 2 * day
    )
    if (late)
      return `Phone companies in the US allow a text about a cart only in the first 48 hours, and ${name(late)} would go out ${goesOut(minutesOf(late))}.`
  }
  // The first message's day says which flow this is on the Journey page.
  const start: Start = recipe.starts ?? 'list'
  if (sharesItsStart(start)) {
    const [from, until] = slotSpan(start, messagesOf(kind)[0]!.waitHours)
    const at = minutesOf(first)
    if (at < from * hour || (until !== null && at >= until * hour))
      return `The first message of this flow goes out ${[
        ...(from ? [`${lasting(from * hour)} or more`] : []),
        ...(until !== null ? [`less than ${lasting(until * hour)}`] : [])
      ].join(
        ' and '
      )} after ${recipe.startWords}. Another flow on your Journey is for the time ${at < from * hour ? 'before' : 'after'} that.`
  }
  // An order that starts the flow also stops it: it cannot write at once.
  if (
    recipe.starts &&
    recipe.stops.includes(recipe.starts) &&
    minutesOf(first) === 0
  )
    return 'The first message of this flow cannot go out right away.'
  return null
}

/** The messages after one goes out at another time. */
export const movedTo = <M extends Timed>(
  messages: M[],
  position: number,
  minutes: number
): M[] =>
  messages.map((m) =>
    m.position === position
      ? {
          ...m,
          waitHours: Math.floor(minutes / hour),
          waitMinutes: minutes % hour
        }
      : m
  )
export const without = <M extends Timed>(messages: M[], position: number) =>
  messages.filter((m) => m.position !== position)

/** The messages with one more, in the order they are sent (FLOW-121). */
export const newPosition = 0
export const withNew = (
  messages: Timed[],
  channel: 'email' | 'text',
  minutes: number
): Timed[] =>
  [
    ...messages,
    {
      position: newPosition,
      ...(channel === 'text' ? { channel } : {}),
      waitHours: Math.floor(minutes / hour),
      waitMinutes: minutes % hour
    }
  ].sort((a, b) => minutesOf(a) - minutesOf(b))

const usualTimes = [2, 3, 6, 12, 24, 48, 72, 96, 120, 168, 240, 336, 480]
  .map((h) => h * hour)
  .concat([30, 60, 90, 100, 120, 200].map((d) => d * day))

/** A time after `from` that one more message can really have; null: none. */
export const roomFor = (
  kind: FlowKind,
  messages: Timed[],
  channel: 'email' | 'text',
  from = messages.length ? minutesOf(messages.at(-1)!) : 0
): number | null =>
  usualTimes.find(
    (minutes) =>
      minutes > from &&
      timesProblem(kind, withNew(messages, channel, minutes)) === null
  ) ?? null

/** A later time the open message can really have, as an idea to click. */
export function laterTime(
  kind: FlowKind,
  messages: Timed[],
  position: number
): number | null {
  const now = messages.find((m) => m.position === position)
  if (!now) return null
  return (
    usualTimes.find(
      (minutes) =>
        minutes > minutesOf(now) &&
        timesProblem(kind, movedTo(messages, position, minutes)) === null
    ) ?? null
  )
}
