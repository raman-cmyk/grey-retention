/**
 * FLOW-103: the one flow GROS may make in a store's own Klaviyo for a place
 * on the customer journey. Pure request builders: the client
 * (`createJourneyFlow`) sends exactly this body, so no caller can pass
 * another definition. Like every write, nothing is sent while the Klaviyo
 * write lock is on (docs/KLAVIYO_WRITE_LOCK.md).
 *
 * The flow is started by one event, or by joining one list (FLOW-109). It
 * stops for anyone who did one of the `stops` events after entering, lets a
 * person in again only after `reentryDays`, or never, and sends its emails
 * after fixed waits. Klaviyo makes every new flow a draft and every email here
 * is a draft too: nothing is sent until the owner turns it on.
 *
 * The shape is Klaviyo's Create Flow at revision 2026-10-15 (a metric
 * or list trigger, `profile_filter`, `reentry_criteria`, `time-delay` and
 * `send-email` actions). It has not been tried against a real account yet:
 * docs/FLOW_LEFT_A_CART_PLAN.md, "Must be proved first".
 */

/** The longest wait before an email, in hours: 210 days. */
const longestWait = 5040
const kid = /^[A-Za-z0-9_-]{1,64}$/
const email = /^[^\s@<>"]{1,64}@[^\s@<>"]{1,190}\.[A-Za-z]{2,24}$/
/** Words an email shows as they are: no template tag can be written in them. */
const plainWords = (max: number) => new RegExp(`^[^{}<>\\r\\n]{1,${max}}$`, 'u')

export const journeyFlowPath = '/api/flows'

/** The flows an event starts (`flows:read`, `metrics:read`). */
export const flowsStartedByPath = (metricId: string) => {
  if (!kid.test(metricId)) throw new Error('Not a Klaviyo metric id')
  return `/api/metrics/${metricId}/flow-triggers?fields[flow]=name,status,archived,trigger_type`
}

/** Flows of exactly this name (`flows:read`), for a look after a lost answer. */
export const journeyFlowByNamePath = (name: string) => {
  if (!/^[^"\\\r\n]{1,120}$/.test(name)) throw new Error('Not a flow name')
  return `/api/flows?${new URLSearchParams({
    'fields[flow]': 'name,status,archived,trigger_type',
    filter: `equals(name,"${name}")`
  })}`
}

/** One flow, as Klaviyo has it now (`flows:read`). */
export const journeyFlowNowPath = (flowId: string) => {
  if (!kid.test(flowId)) throw new Error('Not a Klaviyo flow id')
  return `/api/flows/${flowId}?fields[flow]=name,status,archived,trigger_type`
}
/** Update Flow Status for one flow (`flows:write`). */
export const journeyFlowStatusPath = (flowId: string) => {
  if (!kid.test(flowId)) throw new Error('Not a Klaviyo flow id')
  return `/api/flows/${flowId}`
}

/**
 * FLOW-104: Klaviyo's Update Flow Status, which sets the flow and every
 * action in it. `live` only on the owner's Turn on, `draft` on Turn off;
 * only for a flow GROS made and recorded. Nothing else of the flow can be
 * changed through it.
 */
export function journeyFlowStatusBody(
  flowId: string,
  status: 'live' | 'draft'
) {
  if (!kid.test(flowId) || (status !== 'live' && status !== 'draft'))
    throw new Error('Not a Klaviyo flow status')
  return { data: { type: 'flow', id: flowId, attributes: { status } } }
}

/**
 * The flow's fixed name: GROS's, the place, and the first letters of the
 * GROS flow it was made for, so a lost answer is found again by exactly
 * this name and never mistaken for an older flow.
 */
export function journeyFlowName(place: string, flowId: string) {
  const mark = flowId.replace(/[^a-f0-9]/gi, '').slice(0, 8)
  if (mark.length !== 8 || !plainWords(60).test(place))
    throw new Error('Not a journey flow')
  return `GROS · ${place} (${mark})`
}

export type JourneyFlowEmail = {
  /** Hours after the event that starts the flow. */
  afterHours: number
  templateId: string
  subject: string
  preview: string
}
export type JourneyFlowInput = {
  /** From `journeyFlowName`. */
  name: string
  /** The event that starts the flow, or the list whose new members start it. */
  start: { type: 'metric' | 'list'; id: string }
  /** Events that take a person out once they happen after entering. */
  stopMetricIds: string[]
  /**
   * Events that also keep a person out who did one in the last `days`: they
   * are in another flow of GROS's then, and nobody gets both (FLOW-108).
   */
  recentStops?: { metricIds: string[]; days: number }
  /**
   * A person comes in again only after this many days; 0: every time; null:
   * never.
   */
  reentryDays: number | null
  emails: JourneyFlowEmail[]
  smartSending: boolean
  /** The account's default sender (Klaviyo's own), when it has one. */
  fromEmail?: string | null
  fromLabel?: string | null
}

const never = (metricId: string, timeframe: Record<string, unknown>) => ({
  conditions: [
    {
      type: 'profile-metric',
      metric_id: metricId,
      measurement: 'count',
      measurement_filter: { type: 'numeric', operator: 'equals', value: 0 },
      timeframe_filter: { type: 'date', ...timeframe }
    }
  ]
})

/** A wait in whole days when it is one, in hours otherwise. */
const delay = (hours: number) =>
  hours % 24 === 0
    ? { unit: 'days', value: hours / 24 }
    : { unit: 'hours', value: hours }

/** The create-flow request. Throws on anything that is not this flow. */
export function journeyFlowBody(input: JourneyFlowInput) {
  const waits = input.emails.map((e) => e.afterHours)
  const recent = input.recentStops ?? { metricIds: [], days: 1 }
  const stops = [...input.stopMetricIds, ...recent.metricIds]
  if (
    !/^GROS · [^{}<>\r\n]{1,60} \([a-f0-9]{8}\)$/i.test(input.name) ||
    (input.start.type !== 'metric' && input.start.type !== 'list') ||
    !kid.test(input.start.id) ||
    stops.length > 10 ||
    !stops.every((id) => kid.test(id)) ||
    new Set(stops).size !== stops.length ||
    recent.metricIds.includes(input.start.id) ||
    // FLOW-111: an order may start the flow and the next one stop it. Then
    // every order has to count, or a second one ends the first wait and
    // starts no other, and the first email has to come later.
    (input.stopMetricIds.includes(input.start.id) &&
      (input.reentryDays !== 0 || !((waits[0] ?? 0) > 0))) ||
    !Number.isInteger(recent.days) ||
    recent.days < 1 ||
    recent.days > 30 ||
    // Klaviyo asks again before each email, so the days must reach back past
    // the start: otherwise an early stop would be forgotten by the last one.
    (recent.metricIds.length > 0 && recent.days * 24 <= (waits.at(-1) ?? 0)) ||
    (input.reentryDays !== null &&
      (!Number.isInteger(input.reentryDays) ||
        input.reentryDays < 0 ||
        input.reentryDays > 365)) ||
    input.emails.length < 1 ||
    input.emails.length > 6 ||
    typeof input.smartSending !== 'boolean' ||
    !waits.every(
      (h, i) =>
        Number.isInteger(h) &&
        h >= 0 &&
        h <= longestWait &&
        (i === 0 || h > waits[i - 1]!)
    ) ||
    !input.emails.every(
      (e) =>
        kid.test(e.templateId) &&
        plainWords(300).test(e.subject) &&
        (e.preview === '' || plainWords(300).test(e.preview))
    ) ||
    (input.fromEmail != null && !email.test(input.fromEmail)) ||
    (input.fromLabel != null &&
      (input.fromLabel.length > 100 || /[<>{}\r\n]/.test(input.fromLabel)))
  )
    throw new Error('Not a journey flow')
  const actions: Record<string, unknown>[] = []
  input.emails.forEach((e, i) => {
    const n = i + 1
    const wait = e.afterHours - (waits[i - 1] ?? 0)
    if (wait > 0)
      actions.push({
        temporary_id: `gros-wait-${n}`,
        type: 'time-delay',
        links: { next: `gros-email-${n}` },
        data: delay(wait)
      })
    const after = input.emails[i + 1]
    actions.push({
      temporary_id: `gros-email-${n}`,
      type: 'send-email',
      links: {
        next: !after
          ? null
          : after.afterHours > e.afterHours
            ? `gros-wait-${n + 1}`
            : `gros-email-${n + 1}`
      },
      data: {
        message: {
          name: `Email ${n}`,
          ...(input.fromEmail ? { from_email: input.fromEmail } : {}),
          ...(input.fromLabel ? { from_label: input.fromLabel } : {}),
          subject_line: e.subject,
          preview_text: e.preview,
          template_id: e.templateId,
          smart_sending_enabled: input.smartSending,
          transactional: false
        },
        status: 'draft'
      }
    })
  })
  return {
    data: {
      type: 'flow',
      attributes: {
        name: input.name,
        definition: {
          triggers: [{ type: input.start.type, id: input.start.id }],
          // Klaviyo joins the groups with "and": none of the stop events.
          ...(stops.length
            ? {
                profile_filter: {
                  condition_groups: [
                    ...input.stopMetricIds.map((id) =>
                      never(id, { operator: 'flow-start' })
                    ),
                    ...recent.metricIds.map((id) =>
                      never(id, {
                        operator: 'in-the-last',
                        quantity: recent.days,
                        unit: 'day'
                      })
                    )
                  ]
                }
              }
            : {}),
          // Klaviyo's "all time" with 1 means no second time; 0 days means
          // every time, as in its own Create Flow example.
          reentry_criteria:
            input.reentryDays === null
              ? { duration: 1, unit: 'alltime' }
              : { duration: input.reentryDays, unit: 'day' },
          actions,
          entry_action_id: String(actions[0]!.temporary_id)
        }
      }
    }
  }
}
