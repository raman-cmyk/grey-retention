/**
 * AUD-HOME-002 (owner request, 14 December 2026): the Klaviyo segment GROS
 * builds in a store's own account to find profiles that cost money and
 * never engage, and the suppression job for it. Pure body builders: the
 * client (`createSavingsSegment`, `suppressSavingsSegment`) sends exactly
 * these, so no caller can pass another segment definition or profile list.
 *
 * Who is in it: anyone Klaviyo can send marketing email to who got at
 * least 5 emails in the last 180 days and opened none, clicked none and
 * (when the store sends orders) ordered nothing in that time. "At least 5
 * received" keeps out new sign-ups who simply have not had time to open.
 * Apple Mail privacy opens count as opens, so they keep people out: the
 * segment errs on the side of leaving someone in the plan.
 */

export const savingsSegmentName = 'GROS · Never engages (180 days)'
export const savingsDays = 180
export const savingsMinReceived = 5

export type SavingsMetrics = {
  /** Klaviyo's own Received Email, Opened Email and Clicked Email. */
  receivedEmail: string
  openedEmail: string
  clickedEmail: string
  /** Every Placed Order metric the store has (Shopify, API, POS …). */
  placedOrders: string[]
}

const metricId = /^[A-Za-z0-9]{1,32}$/
const segmentId = /^[A-Za-z0-9]{1,32}$/

const inLast = {
  type: 'date',
  operator: 'in-the-last',
  unit: 'day',
  quantity: savingsDays
} as const

const counted = (metric: string, operator: string, value: number) => ({
  conditions: [
    {
      type: 'profile-metric',
      metric_id: metric,
      measurement: 'count',
      measurement_filter: { type: 'numeric', operator, value },
      timeframe_filter: inLast
    }
  ]
})

/** The create-segment request. Throws on an id that is not Klaviyo's. */
export function savingsSegmentBody(metrics: SavingsMetrics) {
  const ids = [
    metrics.receivedEmail,
    metrics.openedEmail,
    metrics.clickedEmail,
    ...metrics.placedOrders
  ]
  if (metrics.placedOrders.length > 10 || !ids.every((id) => metricId.test(id)))
    throw new Error('Not a Klaviyo metric id')
  return {
    data: {
      type: 'segment',
      attributes: {
        name: savingsSegmentName,
        is_starred: false,
        definition: {
          // Groups are joined with AND: one condition per group.
          condition_groups: [
            {
              conditions: [
                {
                  type: 'profile-marketing-consent',
                  consent: {
                    channel: 'email',
                    can_receive_marketing: true,
                    consent_status: { subscription: 'any' }
                  }
                }
              ]
            },
            counted(
              metrics.receivedEmail,
              'greater-than-or-equal',
              savingsMinReceived
            ),
            counted(metrics.openedEmail, 'equals', 0),
            counted(metrics.clickedEmail, 'equals', 0),
            ...metrics.placedOrders.map((id) => counted(id, 'equals', 0))
          ]
        }
      }
    }
  }
}

/** Suppresses the current members of one segment: no emails, no list. */
export function suppressSegmentBody(id: string) {
  if (!segmentId.test(id)) throw new Error('Not a Klaviyo segment id')
  return {
    data: {
      type: 'profile-suppression-bulk-create-job',
      attributes: {},
      relationships: { segment: { data: { type: 'segment', id } } }
    }
  }
}

export const savingsSegmentPath = '/api/segments'
export const suppressionJobPath = '/api/profile-suppression-bulk-create-jobs'

/**
 * Finds GROS's segment by its exact name (Klaviyo's list of segments cannot
 * give a size: `segmentCheckPath` reads it).
 */
export const savingsSegmentLookup = `/api/segments?filter=${encodeURIComponent(
  `equals(name,"${savingsSegmentName}")`
)}&fields[segment]=name`

/** One segment's name, rules, processing state and size. */
export const segmentCheckPath = (id: string) => {
  if (!segmentId.test(id)) throw new Error('Not a Klaviyo segment id')
  return `/api/segments/${id}?fields[segment]=name,definition,is_processing&additional-fields[segment]=profile_count`
}

type Loose = Record<string, unknown>
const obj = (v: unknown): Loose | null =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Loose) : null

/** A `profile-metric` condition: count, in the last 180 days, this filter. */
function metricRule(condition: Loose, operator: string, value: number) {
  const filter = obj(condition.measurement_filter)
  const time = obj(condition.timeframe_filter)
  return (
    condition.type === 'profile-metric' &&
    condition.measurement === 'count' &&
    typeof condition.metric_id === 'string' &&
    (condition.metric_filters ?? null) === null &&
    filter?.operator === operator &&
    filter.value === value &&
    time?.operator === 'in-the-last' &&
    time.unit === 'day' &&
    time.quantity === savingsDays
  )
}

/**
 * The segment's rules are still GROS's own: can get marketing email, 5+
 * received, no opens, no clicks, no orders, in 180 days. Someone who kept
 * the name but changed the rules (say, to everyone) makes this false, and
 * then GROS neither prices nor suppresses it.
 */
export function isSavingsDefinition(definition: unknown): boolean {
  const groups = obj(definition)?.condition_groups
  if (!Array.isArray(groups) || groups.length < 4 || groups.length > 14)
    return false
  const only = groups.map((g) => {
    const conditions = obj(g)?.conditions
    return Array.isArray(conditions) && conditions.length === 1
      ? obj(conditions[0])
      : null
  })
  if (only.some((c) => c === null)) return false
  const [consent, received, ...none] = only as Loose[]
  const c = obj(consent!.consent)
  return (
    consent!.type === 'profile-marketing-consent' &&
    c?.channel === 'email' &&
    c.can_receive_marketing === true &&
    obj(c.consent_status)?.subscription === 'any' &&
    metricRule(received!, 'greater-than-or-equal', savingsMinReceived) &&
    none.length >= 2 &&
    none.every((rule) => metricRule(rule, 'equals', 0))
  )
}

/**
 * The account's active profiles and email sends with their plan limits, and
 * its SMS meter (an Email + SMS plan is priced differently).
 */
export const billingUsagePath = `/api/billing-usage?filter=${encodeURIComponent(
  'any(id,["active_profiles","email_sends","sms_credits"])'
)}`
