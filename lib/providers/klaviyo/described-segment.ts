import {
  isBuyerRule,
  type SegmentDefinition,
  type SegmentRule
} from '@/features/segments/rules'
import { localTimeCandidates } from '@/lib/local-time'

/**
 * SEG-DESCRIBE-001: a segment the owner described, as Klaviyo's segment
 * definition. A pure body builder: `createDescribedSegment` sends exactly
 * this, so no caller can pass a definition of its own.
 *
 * Klaviyo joins groups with AND and the conditions inside a group with OR.
 */
export type SegmentMetrics = {
  openedEmail: string | null
  clickedEmail: string | null
  /** The store's own Placed Order metric. */
  placedOrder: string | null
  viewedProduct: string | null
  addedToCart: string | null
  startedCheckout: string | null
}
export type DescribedSegment = {
  channel: 'email' | 'sms'
  segment: SegmentDefinition
  metrics: SegmentMetrics
  /** The store's, for rules that name a day. */
  timezone: string
}

export const segmentsPath = '/api/segments'
const metricId = /^[A-Za-z0-9]{1,32}$/

/** The furthest back an email segment may look for an open or a click. */
export const engagedLimitDays = 180

type Condition = Record<string, unknown>

const timeframe = (days: number | null) =>
  days === null
    ? { type: 'date', operator: 'alltime' }
    : { type: 'date', operator: 'in-the-last', unit: 'day', quantity: days }

const midnight = (date: string, timezone: string) => {
  // A day whose midnight a clock change skips starts an hour later.
  const at =
    localTimeCandidates(`${date}T00:00`, timezone)[0] ??
    localTimeCandidates(`${date}T01:00`, timezone)[0]
  if (!at) throw new Error('Not a day')
  return at
}
const nextDay = (date: string) =>
  new Date(Date.parse(`${date}T12:00:00Z`) + 86_400_000)
    .toISOString()
    .slice(0, 10)

const metric = (
  id: string | null,
  days: number | null,
  operator: string,
  value: number,
  more: {
    measurement?: 'sum'
    products?: string[]
    between?: { start: string; end: string }
    after?: string
  } = {}
): Condition => {
  if (!id || !metricId.test(id)) throw new Error('Not a Klaviyo metric id')
  return {
    type: 'profile-metric',
    metric_id: id,
    measurement: more.measurement ?? 'count',
    measurement_filter: { type: 'numeric', operator, value },
    timeframe_filter: more.between
      ? { type: 'date', operator: 'between-static', ...more.between }
      : more.after
        ? { type: 'date', operator: 'after', date: more.after }
        : timeframe(days),
    ...(more.products
      ? {
          metric_filters: [
            {
              property: 'Items',
              filter: {
                type: 'list',
                operator: 'contains-any',
                value: more.products
              }
            }
          ]
        }
      : {})
  }
}

/** Klaviyo keeps a country's name; some stores send its code. */
const countryValues = (codes: string[]) => {
  const names = new Intl.DisplayNames(['en'], { type: 'region' })
  return [...new Set(codes.flatMap((code) => [names.of(code) ?? code, code]))]
}

/**
 * The AND groups for one rule, or for its opposite when it leaves people
 * out. Someone whose country is unknown is not left out by a country rule.
 */
function groups(
  rule: SegmentRule,
  m: SegmentMetrics,
  timezone: string,
  leaveOut: boolean
): Condition[][] {
  const some = (
    id: string | null,
    days: number | null,
    atLeast = 1,
    products?: string[]
  ) => [
    [
      metric(
        id,
        days,
        leaveOut ? 'less-than' : 'greater-than-or-equal',
        atLeast,
        { products }
      )
    ]
  ]
  switch (rule.kind) {
    case 'cart': {
      // Many stores send only one of the two.
      const ids = [m.addedToCart, m.startedCheckout].filter((id) => id !== null)
      if (!ids.length) throw new Error('No cart metric')
      const each = ids.map((id) => some(id, rule.withinDays)[0]![0]!)
      return leaveOut ? each.map((c) => [c]) : [each]
    }
    case 'engaged': {
      const ids =
        rule.action === 'opened'
          ? [m.openedEmail]
          : rule.action === 'clicked'
            ? [m.clickedEmail]
            : [m.openedEmail, m.clickedEmail].filter((id) => id !== null)
      if (!ids.length) throw new Error('No email metric')
      const each = ids.map((id) => some(id, rule.withinDays)[0]![0]!)
      return leaveOut ? each.map((c) => [c]) : [each]
    }
    case 'purchased':
      return some(m.placedOrder, rule.withinDays, rule.atLeast)
    case 'not_purchased':
      return [
        [
          leaveOut
            ? metric(m.placedOrder, rule.withinDays, 'greater-than-or-equal', 1)
            : metric(m.placedOrder, rule.withinDays, 'equals', 0)
        ]
      ]
    case 'spent':
      return [
        [
          metric(
            m.placedOrder,
            rule.withinDays,
            leaveOut ? 'less-than' : 'greater-than-or-equal',
            rule.atLeast,
            { measurement: 'sum' }
          )
        ]
      ]
    case 'bought_product':
      return some(m.placedOrder, rule.withinDays, 1, rule.products)
    case 'purchased_between':
      return [
        [
          metric(
            m.placedOrder,
            null,
            leaveOut ? 'less-than' : 'greater-than-or-equal',
            1,
            rule.to === null
              ? { after: midnight(rule.from, timezone) }
              : {
                  between: {
                    start: midnight(rule.from, timezone),
                    end: midnight(nextDay(rule.to), timezone)
                  }
                }
          )
        ]
      ]
    case 'viewed':
      return some(m.viewedProduct, rule.withinDays)
    case 'joined':
      return [
        [
          {
            type: 'profile-property',
            property: 'created',
            filter: {
              type: 'date',
              operator: leaveOut ? 'at-least' : 'in-the-last',
              unit: 'day',
              quantity: rule.withinDays
            }
          }
        ]
      ]
    case 'country':
      return [
        [
          {
            type: 'profile-property',
            property: "location['country']",
            filter: {
              type: 'string',
              operator: leaveOut ? 'not-in' : 'in',
              value: countryValues(rule.countries)
            }
          }
        ]
      ]
  }
}

/** Throws on a metric the store lacks, or an email segment of people who
 * neither bought nor read emails. */
export function describedSegmentBody({
  channel,
  segment,
  metrics,
  timezone
}: DescribedSegment) {
  if (
    channel === 'email' &&
    !segment.include.some(
      (r) =>
        isBuyerRule(r) ||
        (r.kind === 'engaged' && r.withinDays <= engagedLimitDays)
    )
  )
    throw new Error('An email segment needs people who bought, open or click')
  return {
    data: {
      type: 'segment',
      attributes: {
        name: segment.name,
        is_starred: false,
        definition: {
          condition_groups: [
            [
              {
                type: 'profile-marketing-consent',
                consent: {
                  channel,
                  can_receive_marketing: true,
                  consent_status: {
                    subscription: channel === 'sms' ? 'subscribed' : 'any'
                  }
                }
              }
            ],
            ...segment.include.flatMap((r) =>
              groups(r, metrics, timezone, false)
            ),
            ...segment.exclude.flatMap((r) =>
              groups(r, metrics, timezone, true)
            )
          ].map((conditions) => ({ conditions }))
        }
      }
    }
  }
}
