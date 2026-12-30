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

const subscriptionFix = 'Connect it, then send its sample events'
export const signals: Record<
  SignalKey,
  {
    name: string
    pattern: RegExp
    source: string
    /** What the owner does in his own app. */
    fix: string
  }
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
      /^([\w .]+: |[\w .]+ - |commerce |loop[ _])?(new )?subscription[ _]?(started|created|activated)\b/i,
    source: 'Your subscription app',
    fix: subscriptionFix
  },
  subUpcoming: {
    name: 'Next box ships soon',
    pattern:
      /^([\w .]+: |[\w .]+ - |commerce |loop[ _])?((subscription )?order[ _]upcoming|upcoming[ _](subscription )?order)\b/i,
    source: 'Your subscription app',
    fix: subscriptionFix
  },
  subSkipped: {
    name: 'Skips or pauses a box',
    pattern:
      /^([\w .]+: |[\w .]+ - |commerce |loop[ _])?((subscription|(contract )?order|charge|box)[ _](skipped|paused)|skipped (order|charge|box))\b/i,
    source: 'Your subscription app',
    fix: subscriptionFix
  },
  subFailed: {
    name: 'Subscription payment fails',
    // Not a payment that fails in the checkout.
    pattern:
      /^(?!.*\bcheckout\b)(.*\b)?(loop_)?(charge|payment|billing)([ _]attempt)?[ _]failed\b/i,
    source: 'Your subscription app',
    fix: subscriptionFix
  },
  subCancelled: {
    name: 'Cancels a subscription',
    pattern:
      /^([\w .]+: |[\w .]+ - |commerce |loop[ _])?subscription[ _]?(cancell?ed|expired)\b/i,
    source: 'Your subscription app',
    fix: subscriptionFix
  }
}
export const signalKeys = Object.keys(signals) as SignalKey[]
export const subscription = (key: SignalKey) => key.startsWith('sub')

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
/** What starts a flow: one of the store's events, or joining a list. */
export type Start = SignalKey | 'list'
/** Starts that several flows share: the first message's day tells them apart. */
const along: Partial<Record<Start, [slot: SlotKey, fromHours: number][]>> = {
  list: [
    ['welcome', 0],
    ['firstProduct', week]
  ],
  order: [
    ['order', 0],
    ['again', week],
    ['winBack', 45 * 24],
    ['lost', 180 * 24]
  ],
  shipped: [
    ['shipped', 0],
    ['checkIn', week]
  ],
  delivered: [
    ['delivered', 0],
    ['checkIn', week]
  ],
  subStarted: [
    ['subStarted', 0],
    ['subCheckIn', week]
  ]
}
export const sharesItsStart = (start: Start) => !!along[start]
export const slotAfter = (start: Start, firstHours: number): SlotKey =>
  along[start]?.findLast(([, from]) => firstHours >= from)?.[0] ??
  (start as SignalKey)
/** The hours in which a first message is in the same slot as at this one. */
export const slotSpan = (
  start: Start,
  hours: number
): [from: number, until: number | null] => {
  const ways = along[start] ?? []
  const i = ways.findLastIndex(([, from]) => hours >= from)
  return [ways[i]?.[1] ?? 0, ways[i + 1]?.[1] ?? null]
}
/** Whether a first message that comes this late or later can be in this slot. */
export const canStillBe = (start: Start, slot: SlotKey, fromHours: number) => {
  const slots = (along[start] ?? []).map(([key]) => key)
  return slots.indexOf(slotAfter(start, fromHours)) <= slots.indexOf(slot)
}

/** How many orders ever; `most` null: no limit. */
export type OrderRange = { least: number; most: number | null }
/**
 * FLOW-114: whose orders these places are for, so that a customer gets one
 * thank you for an order and not two.
 */
export const orderRanges: Partial<Record<SlotKey, OrderRange>> = {
  firstProduct: { least: 0, most: 0 },
  order: { least: 1, most: 1 },
  second: { least: 2, most: 2 },
  best: { least: 3, most: null }
}
export const overlaps = (a: OrderRange, b: OrderRange) =>
  a.least <= (b.most ?? Infinity) && b.least <= (a.most ?? Infinity)

/** The orders ever one rule asks for; null when it is not such a rule. */
function ordersAsked(
  c: Condition,
  counts: (metricId: string) => boolean
): OrderRange | null {
  const part = (v: unknown) => (v ?? {}) as Record<string, unknown>
  const { operator, value: n } = part(c.measurement_filter)
  if (
    c.type !== 'profile-metric' ||
    !counts(String(c.metric_id)) ||
    c.measurement !== 'count' ||
    part(c.timeframe_filter).operator !== 'alltime' ||
    // Orders of one product say nothing about how many orders there were.
    (Array.isArray(c.metric_filters) && c.metric_filters.length) ||
    typeof n !== 'number'
  )
    return null
  switch (operator) {
    case 'equals':
      return { least: n, most: n }
    case 'greater-than':
      return { least: n + 1, most: null }
    case 'greater-than-or-equal':
      return { least: n, most: null }
    case 'less-than':
      return { least: 0, most: n - 1 }
    case 'less-than-or-equal':
      return { least: 0, most: n }
    default:
      return null
  }
}

/** How many orders everyone who gets this flow has. */
export function ordersOf(
  flow: Pick<FlowDefinition, 'filters' | 'triggers'>,
  /** Whether this event counts as an order here. */
  counts: (metricId: string) => boolean
): OrderRange {
  // Klaviyo joins the groups with "and": one rule alone in a group holds
  // for everyone who gets the flow.
  return [...flow.filters, ...(flow.triggers[0]?.filters ?? [])]
    .flatMap((group) =>
      group.length === 1 ? (ordersAsked(group[0]!, counts) ?? []) : []
    )
    .reduce<OrderRange>(
      (all, one) => ({
        least: Math.max(all.least, one.least),
        most:
          all.most === null
            ? one.most
            : one.most === null
              ? all.most
              : Math.min(all.most, one.most)
      }),
      { least: 0, most: null }
    )
}
/** Its own event's orders only: a count of another event says nothing here. */
export const ordersAtStart = (flow: FlowDefinition) => {
  const start = flow.triggers[0]?.id
  return ordersOf(flow, (id) => !!start && id === start)
}

/** What a flow does, from what starts it and when it first writes. */
export function slotOf(
  flow: FlowDefinition,
  metrics: Map<string, NamedMetric>
): SlotKey | null {
  const trigger = flow.triggers[0]
  const metric = metrics.get(trigger?.id ?? '')
  const start: Start | null =
    trigger?.type === 'list'
      ? 'list'
      : trigger?.type === 'metric' && metric
        ? signalOf(metric)
        : null
  if (!start) return null
  const first = firstMessageHours(flow)
  // An order starts so many flows that one without a message can be any.
  if (first === null && start === 'order') return null
  return slotAfter(start, first ?? 0)
}

/**
 * FLOW-112: where the Journey page shows a flow. Finer than `slotOf`: right
 * after an order, how many orders it asks for tells the flows apart.
 */
export function placeOf(
  flow: FlowDefinition,
  metrics: Map<string, NamedMetric>
): SlotKey | null {
  const slot = slotOf(flow, metrics)
  if (slot !== 'order') return slot
  const { least } = ordersOf(flow, (id) => {
    const metric = metrics.get(id)
    return !!metric && signalOf(metric) === 'order'
  })
  return least >= 3 ? 'best' : least === 2 ? 'second' : slot
}
/** The places right after an order, told apart by how many there were. */
const rightAfterOrder: SlotKey[] = ['order', 'second', 'best']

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
  /** The store's flows that are on, as the list under the arch shows them. */
  live: number
}
export type JourneyMap = {
  stages: StageView[]
  /** Flows we could read but not place. */
  other: FlowCard[]
  /**
   * CAMP-NEXT-001: per live flow that starts with an order, its names,
   * subjects and rules in one text: which products it is about.
   */
  afterOrder: string[]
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
    slot: placeOf(f, byId),
    orders: ordersAtStart(f)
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
            .filter(
              (p) =>
                p.job === 'order' &&
                p.slot !== slot.key &&
                rightAfterOrder.includes(slot.key) &&
                overlaps(p.orders, orderRanges[slot.key]!)
            )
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
          live: slots.flatMap((s) => s.flows).filter((f) => f.status === 'live')
            .length
        }
      }),
    other: placed
      .filter((p) => !p.slot)
      .map((p) => p.card)
      .sort(liveFirst),
    afterOrder: input.flows
      .filter((f) => {
        const metric = byId.get(f.triggers[0]?.id ?? '')
        return f.status === 'live' && !!metric && signalOf(metric) === 'order'
      })
      .map((f) =>
        [
          f.name,
          JSON.stringify([f.triggers, f.filters]),
          ...messagesFrom(f, f.entry).flatMap((m) => [m.name, m.subject])
        ].join(' . ')
      ),
    signals: states.filter((s) => subscribes || !subscription(s.key))
  }
}

const otherStarts: Record<string, string> = {
  list: 'Joins a list',
  segment: 'Enters a segment',
  date: 'A date comes up',
  'price-drop': 'A price drops',
  'low-inventory': 'Stock runs low'
}
/** What starts a flow, in the owner's words. */
export function startWords(flow: FlowDefinition, metrics: NamedMetric[]) {
  const trigger = flow.triggers[0]
  const metric = metrics.find((m) => m.id === trigger?.id)
  const key = metric ? signalOf(metric) : null
  if (key) return signals[key].name
  return metric?.name ?? otherStarts[trigger?.type ?? ''] ?? 'Starts in Klaviyo'
}
