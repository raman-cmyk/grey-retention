import type {
  Condition,
  FlowDefinition,
  NamedMetric
} from '@/lib/providers/klaviyo/flow-definitions'
import { firstMessageHours, messagesFrom, type Message } from './sequence'

/**
 * FLOW-101: the customer journey. A flow the store already has is placed by
 * the event that starts it (owner decision, 26 Dec 2026: never by its name,
 * which can be anything). A flow we cannot place is listed on its own.
 */

export type SignalKey =
  | 'viewed'
  | 'active'
  | 'cart'
  | 'checkout'
  | 'order'
  | 'shipped'
  | 'delivered'
  | 'backInStock'
  | 'subStarted'
  | 'subUpcoming'
  | 'subSkipped'
  | 'subFailed'
  | 'subCancelled'

export const signals: Record<
  SignalKey,
  { name: string; pattern: RegExp; source: string; fix: string }
> = {
  active: {
    name: 'Visits the store',
    pattern: /^active on site$/i,
    source: 'Your store platform',
    fix: 'Connect your store platform'
  },
  viewed: {
    name: 'Views a product',
    pattern: /^viewed product$/i,
    source: 'Your store platform',
    fix: 'Connect your store platform'
  },
  cart: {
    name: 'Adds to cart',
    pattern: /^added to cart$/i,
    source: 'Your store platform',
    fix: 'Connect your store platform'
  },
  checkout: {
    name: 'Starts checkout',
    pattern: /^(started checkout|checkout started)$/i,
    source: 'Your store platform',
    fix: 'Connect your store platform'
  },
  order: {
    name: 'Places an order',
    pattern: /^placed order$/i,
    source: 'Your store platform',
    fix: 'Connect your store platform'
  },
  shipped: {
    name: 'Order shipped',
    pattern:
      /^(fulfilled (partial )?order|confirmed shipment|(order|shipment) shipped)$/i,
    source: 'Your store platform',
    fix: 'Connect your store platform'
  },
  delivered: {
    name: 'Order delivered',
    pattern:
      /^((order|shipment|package) delivered|delivered (order|shipment))$/i,
    source: 'Your shipping app',
    fix: 'Connect your shipping app'
  },
  backInStock: {
    name: 'Wants a sold-out product',
    pattern: /^subscribed to back in stock$/i,
    source: 'Klaviyo’s back in stock button',
    fix: 'Add Klaviyo’s back in stock button to your store'
  },
  subStarted: {
    name: 'Starts a subscription',
    pattern:
      /^([\w .]+: |commerce )?(new )?subscription ?(started|created|activated)\b/i,
    source: 'Your subscription app',
    fix: 'Connect your subscription app'
  },
  subUpcoming: {
    name: 'Next box ships soon',
    pattern:
      /^([\w .]+: |commerce )?((subscription )?order upcoming|upcoming (subscription )?order)\b/i,
    source: 'Your subscription app',
    fix: 'Connect your subscription app'
  },
  subSkipped: {
    name: 'Skips or pauses a box',
    pattern:
      /^([\w .]+: |commerce )?((subscription|(contract )?order|charge|box) (skipped|paused)|skipped (order|charge|box))\b/i,
    source: 'Your subscription app',
    fix: 'Turn on this event in your subscription app'
  },
  subFailed: {
    name: 'Subscription payment fails',
    pattern: /\b(charge|payment|billing)( attempt)? failed\b/i,
    source: 'Your subscription app',
    fix: 'Turn on this event in your subscription app'
  },
  subCancelled: {
    name: 'Cancels a subscription',
    pattern: /^([\w .]+: |commerce )?subscription ?(cancell?ed|expired)\b/i,
    source: 'Your subscription app',
    fix: 'Turn on this event in your subscription app'
  }
}
export const signalKeys = Object.keys(signals) as SignalKey[]
const subscription = (key: SignalKey) => key.startsWith('sub')

export type StageKey =
  | 'visitors'
  | 'signedUp'
  | 'left'
  | 'first'
  | 'repeat'
  | 'subscribers'
  | 'best'
  | 'leaving'
  | 'lost'
export type SlotKey =
  | 'welcome'
  | 'firstProduct'
  | 'checkIn'
  | 'again'
  | 'second'
  | 'subCheckIn'
  | 'best'
  | 'winBack'
  | 'lost'
  | SignalKey
/** The three parts of the journey, in order. */
export type PartKey = 'before' | 'bought' | 'leaving'
export const parts: Record<PartKey, string> = {
  before: 'Not bought yet',
  bought: 'Bought',
  leaving: 'Leaving'
}
type Slot = {
  key: SlotKey
  name: string
  when: string
  signal: SignalKey | null
}

type Stage = {
  key: StageKey
  name: string
  part: PartKey
  who: string
  /** Its customers inside a sentence: flows for `people`. */
  people: string
  slots: Slot[]
}
export const stages: Stage[] = [
  {
    key: 'visitors',
    name: 'Visitors',
    part: 'before',
    who: 'On your site, not on your list',
    people: 'visitors',
    slots: []
  },
  {
    key: 'signedUp',
    name: 'Signed up',
    part: 'before',
    who: 'On your list, no order yet',
    people: 'new sign-ups',
    slots: [
      { key: 'welcome', name: 'Welcome', when: 'Joins a list', signal: null },
      {
        key: 'firstProduct',
        name: 'Pick your first product',
        when: 'A week or more after joining',
        signal: null
      }
    ]
  },
  {
    key: 'left',
    name: 'Abandoners',
    part: 'before',
    who: 'Looked, added or almost paid, then left',
    people: 'abandoners',
    slots: [
      {
        key: 'checkout',
        name: 'Left checkout',
        when: 'Starts checkout, does not order',
        signal: 'checkout'
      },
      {
        key: 'cart',
        name: 'Left a cart',
        when: 'Adds to cart, does not check out',
        signal: 'cart'
      },
      {
        key: 'viewed',
        name: 'Browsed and left',
        when: 'Views a product',
        signal: 'viewed'
      },
      {
        key: 'active',
        name: 'Visited and left',
        when: 'Visits the store',
        signal: 'active'
      },
      {
        key: 'backInStock',
        name: 'Back in stock',
        when: 'Wants something sold out',
        signal: 'backInStock'
      }
    ]
  },
  {
    key: 'first',
    name: 'First-time buyers',
    part: 'bought',
    who: 'One order so far',
    people: 'first-time buyers',
    slots: [
      {
        key: 'order',
        name: 'Thank you',
        when: 'Right after an order',
        signal: 'order'
      },
      {
        key: 'shipped',
        name: 'On its way',
        when: 'The order ships',
        signal: 'shipped'
      },
      {
        key: 'delivered',
        name: 'Delivered',
        when: 'The order arrives',
        signal: 'delivered'
      },
      {
        key: 'checkIn',
        name: 'Check in and ask for a review',
        when: 'A week or more after it ships',
        signal: 'shipped'
      },
      {
        key: 'again',
        name: 'Next order',
        when: 'A week or more after an order',
        signal: 'order'
      }
    ]
  },
  {
    key: 'repeat',
    name: 'Repeat buyers',
    part: 'bought',
    who: 'Two orders so far',
    people: 'repeat buyers',
    slots: [
      {
        key: 'second',
        name: 'Second order thank you',
        when: 'Right after a second order',
        signal: 'order'
      }
    ]
  },
  {
    key: 'subscribers',
    name: 'Subscribers',
    part: 'bought',
    who: 'Get a box again and again',
    people: 'subscribers',
    slots: [
      {
        key: 'subStarted',
        name: 'Subscription welcome',
        when: 'Starts a subscription',
        signal: 'subStarted'
      },
      {
        key: 'subCheckIn',
        name: 'How is it going',
        when: 'A week or more after they start',
        signal: 'subStarted'
      },
      {
        key: 'subUpcoming',
        name: 'Box ships soon',
        when: 'Before the next box',
        signal: 'subUpcoming'
      },
      {
        key: 'subSkipped',
        name: 'Skipped a box',
        when: 'Skips or pauses',
        signal: 'subSkipped'
      },
      {
        key: 'subFailed',
        name: 'Payment failed',
        when: 'The card does not work',
        signal: 'subFailed'
      },
      {
        key: 'subCancelled',
        name: 'Cancelled',
        when: 'Cancels a subscription',
        signal: 'subCancelled'
      }
    ]
  },
  {
    key: 'best',
    name: 'Best customers',
    part: 'bought',
    who: 'Three orders or more',
    people: 'best customers',
    slots: [
      {
        key: 'best',
        name: 'Best customer thank you',
        when: 'Right after a third order or later',
        signal: 'order'
      }
    ]
  },
  {
    key: 'leaving',
    name: 'Slipping away',
    part: 'leaving',
    who: 'No order for 45 days or more',
    people: 'customers slipping away',
    slots: [
      {
        key: 'winBack',
        name: 'Win back',
        when: '45 days or more after an order',
        signal: 'order'
      }
    ]
  },
  {
    key: 'lost',
    name: 'Lost',
    part: 'leaving',
    who: 'No order for 180 days or more',
    people: 'lost customers',
    slots: [
      {
        key: 'lost',
        name: 'Last try',
        when: '180 days or more after an order',
        signal: 'order'
      }
    ]
  }
]

/** How many places on the journey wait for this signal. */
export const startsFlows = (key: SignalKey) =>
  stages.flatMap((s) => s.slots).filter((slot) => slot.signal === key).length

/** Klaviyo's own events (Received Email, Clicked Email) are never signals. */
export function signalOf(metric: NamedMetric): SignalKey | null {
  return signalKeys.find((k) => signals[k].pattern.test(metric.name)) ?? null
}

const week = 7 * 24
/** Many flows start with an order: the first message's day tells them apart. */
export const slotAfterOrder = (firstHours: number): SlotKey =>
  firstHours < week
    ? 'order'
    : firstHours < 45 * 24
      ? 'again'
      : firstHours < 180 * 24
        ? 'winBack'
        : 'lost'
const afterOrder: SlotKey[] = ['order', 'again', 'winBack', 'lost']
/** Whether a first message that comes this late or later can be in this slot. */
export const canStillBe = (slot: SlotKey, fromHours: number) =>
  afterOrder.indexOf(slotAfterOrder(fromHours)) <= afterOrder.indexOf(slot)
/** What a flow does, from what starts it and when it first writes. */
export function slotOf(
  flow: FlowDefinition,
  metrics: Map<string, NamedMetric>
): SlotKey | null {
  const trigger = flow.triggers[0]
  if (trigger?.type === 'list') return 'welcome'
  const metric = metrics.get(trigger?.id ?? '')
  if (trigger?.type !== 'metric' || !metric) return null
  const signal = signalOf(metric)
  if (signal !== 'order') return signal
  const first = firstMessageHours(flow)
  return first === null ? null : slotAfterOrder(first)
}

/** The fewest orders ever a rule asks for; null when it is not such a rule. */
function ordersAsked(c: Condition, metrics: Map<string, NamedMetric>) {
  const part = (v: unknown) => (v ?? {}) as Record<string, unknown>
  const metric = metrics.get(String(c.metric_id))
  const { operator, value } = part(c.measurement_filter)
  if (
    c.type !== 'profile-metric' ||
    !metric ||
    signalOf(metric) !== 'order' ||
    c.measurement !== 'count' ||
    part(c.timeframe_filter).operator !== 'alltime' ||
    // Orders of one product say nothing about how many orders there were.
    (Array.isArray(c.metric_filters) && c.metric_filters.length) ||
    typeof value !== 'number'
  )
    return null
  return operator === 'greater-than'
    ? value + 1
    : operator === 'equals' || operator === 'greater-than-or-equal'
      ? value
      : null
}

/**
 * FLOW-112: where the Journey page shows a flow. Finer than what it does
 * (`slotOf`, which Save goes by): a flow for a second order also writes right
 * after an order, so with GROS's Thank you a customer would get both.
 */
export function placeOf(
  flow: FlowDefinition,
  metrics: Map<string, NamedMetric>
): SlotKey | null {
  const slot = slotOf(flow, metrics)
  if (slot === 'order') {
    // Klaviyo joins the groups with "and": one rule alone in a group holds
    // for everyone who gets the flow.
    const orders = [...flow.filters, ...(flow.triggers[0]?.filters ?? [])]
      .flatMap((group) =>
        group.length === 1 ? [ordersAsked(group[0]!, metrics) ?? 0] : []
      )
      .reduce((most, n) => Math.max(most, n), 0)
    return orders >= 3 ? 'best' : orders === 2 ? 'second' : slot
  }
  if ((firstMessageHours(flow) ?? 0) < week) return slot
  switch (slot) {
    case 'welcome':
      return 'firstProduct'
    case 'shipped':
    case 'delivered':
      return 'checkIn'
    case 'subStarted':
      return 'subCheckIn'
    default:
      return slot
  }
}

export type SignalState = 'arriving' | 'quiet' | 'missing' | 'unknown'
/** No event for this long: the store may have stopped sending it. */
export const quietAfterDays = 30
export function signalState(
  /** The matching events' last times; null: never; undefined: not read. */
  last: (string | null | undefined)[],
  /** Every event name was read, so "none" is really none. */
  complete: boolean,
  now: Date
): SignalState {
  const since = now.getTime() - quietAfterDays * 86_400_000
  if (last.some((at) => at && Date.parse(at) >= since)) return 'arriving'
  if (last.some((at) => at === undefined) || (!last.length && !complete))
    return 'unknown'
  return last.length ? 'quiet' : 'missing'
}

export type FlowCard = {
  id: string
  name: string
  status: FlowDefinition['status']
  channels: Message['channel'][]
}
export type SlotView = Slot & {
  flows: FlowCard[]
  /** Shown in another place, but they do this one's job for some people. */
  beside: FlowCard[]
  state: SignalState | null
}
export type StageView = Pick<
  Stage,
  'key' | 'name' | 'part' | 'who' | 'people'
> & {
  slots: SlotView[]
  /** Slots with a flow that is on. */
  live: number
}
export type JourneyMap = {
  stages: StageView[]
  /** Flows we could read but not place. */
  other: FlowCard[]
  signals: { key: SignalKey; state: SignalState; last: string | null }[]
}

const card = (flow: FlowDefinition): FlowCard => ({
  id: flow.id,
  name: flow.name,
  status: flow.status,
  channels: messagesFrom(flow, flow.entry).map((m) => m.channel)
})
const liveFirst = (a: FlowCard, b: FlowCard) =>
  Number(b.status === 'live') - Number(a.status === 'live') ||
  a.name.localeCompare(b.name)

export function journeyMap(input: {
  flows: FlowDefinition[]
  metrics: NamedMetric[]
  metricsComplete: boolean
  /** Metric id to its last event; no entry: that read failed. */
  lastEvents: Map<string, string | null>
  now: Date
}): JourneyMap {
  const byId = new Map(input.metrics.map((m) => [m.id, m]))
  const placed = input.flows.map((f) => ({
    card: card(f),
    job: slotOf(f, byId),
    slot: placeOf(f, byId)
  }))
  const states = signalKeys.map((key) => {
    const mine = input.metrics.filter((m) => signalOf(m) === key)
    const last = mine.map((m) => input.lastEvents.get(m.id))
    return {
      key,
      state: signalState(last, input.metricsComplete, input.now),
      last:
        last
          .filter((at): at is string => !!at)
          .sort((a, b) => Date.parse(b) - Date.parse(a))[0] ?? null
    }
  })
  const stateOf = new Map(states.map((s) => [s.key, s.state]))
  // A store without any subscription event does not sell subscriptions.
  const subscribes = input.metrics.some((m) => {
    const key = signalOf(m)
    return key !== null && subscription(key)
  })
  return {
    stages: stages
      .filter((s) => s.key !== 'subscribers' || subscribes)
      .map((stage) => {
        const slots = stage.slots.map((slot) => ({
          ...slot,
          state: slot.signal ? (stateOf.get(slot.signal) ?? 'unknown') : null,
          flows: placed
            .filter((p) => p.slot === slot.key)
            .map((p) => p.card)
            .sort(liveFirst),
          beside: placed
            .filter((p) => p.job === slot.key && p.slot !== slot.key)
            .map((p) => p.card)
            .sort(liveFirst)
        }))
        return {
          key: stage.key,
          name: stage.name,
          part: stage.part,
          who: stage.who,
          people: stage.people,
          slots,
          live: slots.filter((s) => s.flows.some((f) => f.status === 'live'))
            .length
        }
      }),
    other: placed
      .filter((p) => !p.slot)
      .map((p) => p.card)
      .sort(liveFirst),
    signals: states.filter((s) => subscribes || !subscription(s.key))
  }
}
