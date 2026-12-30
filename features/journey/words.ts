import type {
  Condition,
  ConditionGroups,
  FlowAction,
  Way
} from '@/lib/providers/klaviyo/flow-definitions'

/** Klaviyo's flow rules in the owner's words. Pure. */

/** FLOW-104: a flow GROS saved that Klaviyo no longer has. */
export const goneWords =
  'GROS cannot find this flow in the Klaviyo account that is connected now. It may have been deleted there.'

const obj = (v: unknown) => (v ?? {}) as Record<string, unknown>
const plural = (n: number, unit: string) => `${n} ${unit}${n === 1 ? '' : 's'}`

/** "Placed Order" as something a person did. */
const did: [RegExp, string, string][] = [
  [/^(placed order|ordered product)$/i, 'Ordered', 'ordered'],
  [
    /^(started checkout|checkout started)$/i,
    'Started checkout',
    'started checkout'
  ],
  [/^added to cart$/i, 'Added to cart', 'added to cart'],
  [/^viewed product$/i, 'Viewed a product', 'viewed a product'],
  [/^active on site$/i, 'Visited the store', 'visited the store'],
  [/^opened email$/i, 'Opened an email', 'opened an email'],
  [/^clicked email$/i, 'Clicked an email', 'clicked an email'],
  [/^clicked sms$/i, 'Clicked a text', 'clicked a text']
]
const doing = (name: string) => {
  const known = did.find(([pattern]) => pattern.test(name))
  return known
    ? { yes: known[1], no: `Has not ${known[2]}` }
    : { yes: name, no: `No “${name}”` }
}

function timeframe(value: unknown) {
  const t = obj(value)
  if (t.operator === 'flow-start') return ' since this started'
  if (t.operator === 'in-the-last' && typeof t.quantity === 'number')
    return ` in the last ${plural(t.quantity, String(t.unit))}`
  if (t.operator === 'alltime') return ''
  return ' in a set time'
}

const label = (property: unknown) =>
  String(property ?? '')
    .replace(/^properties\[['"](.+)['"]\]$/, '$1')
    .replace(/[_$]+/g, ' ')
    .trim()
    .slice(0, 60)

function valueWords(filter: unknown) {
  const f = obj(filter)
  const many = Array.isArray(f.value) ? f.value : null
  const value = many
    ? many.slice(0, 3).join(', ') +
      (many.length > 3 ? ` and ${many.length - 3} more` : '')
    : f.value
  const shown =
    typeof value === 'boolean' ? (value ? 'yes' : 'no') : String(value ?? '')
  const by: Record<string, string> = {
    equals: `is ${shown}`,
    'not-equals': `is not ${shown}`,
    in: `is ${shown}`,
    'not-in': `is not ${shown}`,
    contains: `includes ${shown}`,
    'contains-any': `includes ${shown}`,
    'not-contains': `does not include ${shown}`,
    'greater-than': `is over ${shown}`,
    'greater-than-or-equal': `is ${shown} or more`,
    'less-than': `is under ${shown}`,
    'less-than-or-equal': `is ${shown} or less`,
    'is-set': 'is known',
    'not-set': 'is not known'
  }
  const said = by[String(f.operator)] ?? null
  return said && said.length > 90 ? `${said.slice(0, 90)}…` : said
}

/** One rule as a statement, or null when we cannot say it safely. */
export function conditionWords(
  c: Condition,
  metricName: (id: string) => string | null
): string | null {
  switch (c.type) {
    case 'profile-metric': {
      const name = metricName(String(c.metric_id))
      if (!name) return null
      const f = obj(c.measurement_filter)
      const n = typeof f.value === 'number' ? f.value : null
      const { yes, no } = doing(name)
      const when = timeframe(c.timeframe_filter)
      // More filters on the event (which product, how much) change the rule.
      const some =
        Array.isArray(c.metric_filters) && c.metric_filters.length
          ? ' (with extra rules)'
          : ''
      if (c.measurement !== 'count' || n === null) return null
      const never =
        (f.operator === 'equals' && n === 0) ||
        (f.operator === 'less-than' && n === 1) ||
        (f.operator === 'less-than-or-equal' && n === 0)
      if (never) return `${no}${when}${some}`
      const once =
        (f.operator === 'greater-than' && n === 0) ||
        (f.operator === 'greater-than-or-equal' && n === 1)
      if (once) return `${yes}${when}${some}`
      const times: Record<string, string> = {
        equals: `exactly ${plural(n, 'time')}`,
        'greater-than': `more than ${plural(n, 'time')}`,
        'greater-than-or-equal': `${plural(n, 'time')} or more`,
        'less-than': `less than ${plural(n, 'time')}`,
        'less-than-or-equal': `${plural(n, 'time')} or less`
      }
      const count = times[String(f.operator)]
      return count ? `${yes} ${count}${when}${some}` : null
    }
    case 'profile-marketing-consent': {
      const consent = obj(c.consent)
      const channel =
        consent.channel === 'sms'
          ? 'texts'
          : consent.channel === 'push'
            ? 'app messages'
            : 'emails'
      const status = obj(consent.consent_status)
      const can = consent.can_receive_marketing === true
      // A date or a sign-up form in the rule changes who it means.
      if (Array.isArray(status.filters) && status.filters.length) return null
      if (status.subscription === 'any')
        return `${can ? 'Can' : 'Cannot'} get ${channel}`
      if (can && status.subscription === 'subscribed')
        return `Subscribed to ${channel}`
      if (!can && status.subscription === 'unsubscribed')
        return `Unsubscribed from ${channel}`
      return null
    }
    case 'profile-group-membership':
      if (c.timeframe_filter) return null
      return c.is_member
        ? 'In a list or segment you chose'
        : 'Not in a list or segment you chose'
    case 'profile-sample':
      return `A random ${Number(c.percentage)}% of people`
    case 'profile-region': {
      const where =
        c.region === 'united_states' ? 'the United States' : 'the EU'
      return `${c.in_region ? 'In' : 'Not in'} ${where}`
    }
    case 'profile-not-in-flow':
      return obj(c.timeframe_filter).operator === 'alltime'
        ? 'First time in this flow'
        : `Not in this flow${timeframe(c.timeframe_filter)}`
    case 'profile-property':
    case 'metric-property': {
      const name = label(c.type === 'profile-property' ? c.property : c.field)
      const value = valueWords(c.filter)
      // The order's or the cart's products: "Includes Bench mat".
      if (
        c.type === 'metric-property' &&
        /^(items|item names|product ?names?)$/i.test(name) &&
        value?.startsWith('includes ')
      )
        return `I${value.slice(1)}`
      return name && value
        ? `${name.charAt(0).toUpperCase()}${name.slice(1)} ${value}`
        : null
    }
    default:
      return null
  }
}

/** A split's rule as one short question. */
export function splitQuestion(
  { rule, name }: Pick<Extract<FlowAction, { kind: 'split' }>, 'rule' | 'name'>,
  metricName: (id: string) => string | null
): string {
  if (!rule) return name ? `${name}?` : 'Which path?'
  const all = rule.flat()
  const first = all[0] ? conditionWords(all[0], metricName) : null
  if (!first) return 'A rule set in Klaviyo'
  const more = all.length - 1
  return more ? `${first}? (${plural(more, 'more rule')})` : `${first}?`
}

/** A path's name: the owner's own, or who takes it. */
export function wayWords(
  way: Way,
  place: number,
  metricName: (id: string) => string | null
) {
  if (way.name) return way.name
  if (way.rest) return 'Everyone else'
  const rules = way.rule?.flat() ?? []
  const only = rules.length === 1 ? conditionWords(rules[0]!, metricName) : null
  return only ?? `Path ${place}`
}

/** The flow's profile filters, one line each; an unknown one says so. */
export function filterWords(
  filters: ConditionGroups,
  metricName: (id: string) => string | null
): string[] {
  // Klaviyo joins the conditions of one group with "or".
  return filters.map((group) =>
    group
      .map((c) => conditionWords(c, metricName) ?? 'A rule set in Klaviyo')
      .join(' or ')
  )
}

/** A stretch of time in words: 30 minutes, 36 hours, 2 days, 5 days 3 hours. */
export function lasting(minutes: number) {
  // "36 hours" says more than "1 day 12 hours".
  const days = minutes >= 72 * 60 || minutes % 1440 === 0
  const d = days ? Math.floor(minutes / 1440) : 0
  const h = Math.floor((minutes - d * 1440) / 60)
  const m = minutes % 60
  return (
    [
      ...(d ? [plural(d, 'day')] : []),
      ...(h ? [plural(h, 'hour')] : []),
      ...(m ? [plural(m, 'minute')] : [])
    ].join(' ') || '0 minutes'
  )
}

/** Hours after the start: Now, 30 min, 3 hours, Day 2. */
export function atWords(hours: number) {
  if (hours <= 0) return 'Now'
  if (hours < 1) return `${Math.max(1, Math.round(hours * 60))} min`
  if (hours < 24) return plural(Math.round(hours * 10) / 10, 'hour')
  return `Day ${Math.floor(hours / 24)}`
}

/** One text part holds 160 characters, with the name, link and opt out. */
export const maxTextWords = 160
