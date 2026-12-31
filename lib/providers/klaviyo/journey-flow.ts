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
 * after fixed waits, each only to people who agreed to marketing emails by
 * then (FLOW-113). Klaviyo makes every new flow a draft and every email here
 * is a draft too: nothing is sent until the owner turns it on.
 *
 * FLOW-115: a flow can hold texts beside its emails. Each goes only to people
 * who agreed to texts, inside Klaviyo's quiet hours, with the store's name in
 * front and the way to opt out behind it, both written by Klaviyo.
 *
 * The shape is Klaviyo's Create Flow at revision 2026-10-15 (a metric
 * or list trigger, `profile_filter`, `reentry_criteria`, `time-delay` and
 * `send-email` and `send-sms` actions). It has not been tried against a real account yet:
 * docs/FLOW_LEFT_A_CART_PLAN.md, "Must be proved first".
 */
import type { FlowDefinition } from './flow-definitions'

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
  /** Hours after the event that starts the flow, and minutes on top. */
  afterHours: number
  afterMinutes?: number
  templateId: string
  subject: string
  preview: string
}
export type JourneyFlowText = {
  /** Hours after the start, and minutes on top of them. */
  afterHours: number
  afterMinutes?: number
  /** The words, and one link on the line below: `flowTextBody`. */
  body: string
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
   * Only people with this many orders ever, by these events, at the start
   * and before each email (FLOW-114); `most` null: no limit.
   */
  orders?: { metricIds: string[]; least: number; most: number | null }
  /** The first email waits until the product is back in stock (FLOW-114). */
  restock?: boolean
  /**
   * Events of a subscription (FLOW-113): an email leaves out who started one
   * and never cancelled any, and whose next box was announced in the last
   * weeks. Klaviyo cannot ask whether a start or a cancellation came last.
   */
  subscription?: { started: string[]; cancelled: string[]; upcoming: string[] }
  /**
   * A person comes in again only after this many days; 0: every time; null:
   * never.
   */
  reentryDays: number | null
  emails: JourneyFlowEmail[]
  /** Texts between the emails; together at most six messages. */
  texts?: JourneyFlowText[]
  smartSending: boolean
  /** The same for the texts, which Klaviyo counts apart. On when not said. */
  textSmartSending?: boolean
  /**
   * ABT-001: version B of the same messages. A random half of the people gets
   * these, the other half the ones above, from the first step to the last.
   * The times are the same for both, or the halves could not be compared.
   */
  test?: {
    emails: Pick<JourneyFlowEmail, 'templateId' | 'subject' | 'preview'>[]
    /** The words of each text, in the order of `texts`. */
    texts?: string[]
  }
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

/** A box announced this many days ago or less: the subscription runs. */
const upcomingDays = 35

/**
 * FLOW-113, the owner's decision of 28 Dec 2026: every email goes only to
 * people who agreed to marketing emails. Without it Klaviyo also sends to
 * buyers who never signed up. This rule and the one on subscriptions belong to
 * each email, checked when it is due. In the flow's own filter they would also
 * be checked at the start, and someone who agrees or cancels later would never
 * come in.
 */
const agreed = (channel: 'email' | 'sms') => ({
  conditions: [
    {
      type: 'profile-marketing-consent',
      consent: {
        channel,
        can_receive_marketing: true,
        consent_status: { subscription: 'subscribed' }
      }
    }
  ]
})

const cancelledOnce = (metricId: string) => ({
  type: 'profile-metric',
  metric_id: metricId,
  measurement: 'count',
  measurement_filter: { type: 'numeric', operator: 'greater-than', value: 0 },
  timeframe_filter: { type: 'date', operator: 'alltime' }
})

/** Is one of these rules, as Klaviyo gives them back, exactly that? */
const asksWhoAgreed = (
  filters: readonly (readonly Record<string, unknown>[])[],
  channel: 'email' | 'sms'
) =>
  filters.some((group) => {
    const [only] = group
    if (group.length !== 1 || only!.type !== 'profile-marketing-consent')
      return false
    const part = (v: unknown) => (v ?? {}) as Record<string, unknown>
    const consent = part(only!.consent)
    return (
      consent.channel === channel &&
      consent.can_receive_marketing === true &&
      part(consent.consent_status).subscription === 'subscribed'
    )
  })

/**
 * Does every email and every text of a flow, as Klaviyo gives it back, ask
 * for that? An email asks who agreed to emails, a text who agreed to texts.
 */
export function onlyWhoAgreed(flow: FlowDefinition) {
  const actions = [...flow.actions.values()]
  // A test GROS cannot read may hold an email.
  if (actions.some((a) => a.kind === 'other' && /test|experiment/.test(a.type)))
    return false
  const messages = actions.flatMap((a) =>
    a.kind === 'message' && (a.channel === 'email' || a.channel === 'text')
      ? [{ ...a, asks: a.channel === 'email' ? 'email' : 'sms' } as const]
      : []
  )
  if (!messages.length) return asksWhoAgreed(flow.filters, 'email')
  return messages.every(
    // Another version of a message in a test may ask nobody (not read).
    (m) =>
      asksWhoAgreed(flow.filters, m.asks) ||
      (!m.versions && asksWhoAgreed(m.filters, m.asks))
  )
}

/**
 * ABT-001: Klaviyo's own random sample. `percent` of the people who reach
 * the split go the "yes" way (version A), everyone else the "no" way (B).
 */
export const splitFilter = (percent: number) => ({
  condition_groups: [
    { conditions: [{ type: 'profile-sample', percentage: percent }] }
  ]
})

/** Klaviyo counts the order that starts the flow too. */
const orderCount = (
  metricId: string,
  { least, most }: { least: number; most: number | null }
) => ({
  conditions: [
    {
      type: 'profile-metric',
      metric_id: metricId,
      measurement: 'count',
      measurement_filter:
        most === null
          ? { type: 'numeric', operator: 'greater-than', value: least - 1 }
          : { type: 'numeric', operator: 'equals', value: least },
      timeframe_filter: { type: 'date', operator: 'alltime' }
    }
  ]
})

/**
 * A wait of so many minutes: in whole days when it is one, in hours, or in
 * hours and minutes. Klaviyo's `secondary_value` is the next unit down.
 */
const delay = (minutes: number) => {
  const hours = Math.floor(minutes / 60)
  const left = minutes % 60
  if (left && !hours) return { unit: 'minutes', value: left }
  if (left) return { unit: 'hours', value: hours, secondary_value: left }
  return hours % 24 === 0
    ? { unit: 'days', value: hours / 24 }
    : { unit: 'hours', value: hours }
}

/** One https link, or an event's own link with one to fall back on. */
const textLink =
  /^(?:https:\/\/[^\s{}<>'"\\]{1,300}|\{\{ event(?:\.[A-Za-z0-9_.]{1,200}|\|lookup:'[A-Za-z0-9_ ]{1,60}')\|default:'https:\/\/[^\s{}<>'"\\]{1,300}' \}\})$/

/**
 * What a text says in Klaviyo: its words, and the link on the next line.
 * Throws when the words could be read as code or the link is not one.
 */
export function flowTextBody(words: string, link: string) {
  if (!plainWords(300).test(words) || !textLink.test(link))
    throw new Error('Not a flow text')
  return `${words}\n${link}`
}
const isTextBody = (body: string) => {
  const [words, link, ...rest] = body.split('\n')
  return (
    !rest.length &&
    plainWords(300).test(words ?? '') &&
    textLink.test(link ?? '')
  )
}

/** The create-flow request. Throws on anything that is not this flow. */
export function journeyFlowBody(input: JourneyFlowInput) {
  const texts = input.texts ?? []
  // Every message by when it is sent, in minutes after the start.
  const messages = [
    ...input.emails.map((e, i) => ({
      id: `gros-email-${i + 1}`,
      at: e.afterHours * 60 + (e.afterMinutes ?? 0),
      email: e,
      text: null
    })),
    ...texts.map((t, i) => ({
      id: `gros-text-${i + 1}`,
      at: t.afterHours * 60 + (t.afterMinutes ?? 0),
      email: null,
      text: t
    }))
  ].sort((a, b) => a.at - b.at)
  const waits = messages.map((m) => m.at)
  const recent = input.recentStops ?? { metricIds: [], days: 1 }
  const stops = [...input.stopMetricIds, ...recent.metricIds]
  const { started, cancelled, upcoming } = input.subscription ?? {
    started: [],
    cancelled: [],
    upcoming: []
  }
  const subscription = [...started, ...cancelled, ...upcoming]
  const { orders } = input
  if (
    !/^GROS · [^{}<>\r\n]{1,60} \([a-f0-9]{8}\)$/i.test(input.name) ||
    (input.start.type !== 'metric' && input.start.type !== 'list') ||
    !kid.test(input.start.id) ||
    stops.length > 10 ||
    !stops.every((id) => kid.test(id)) ||
    subscription.length > 10 ||
    !subscription.every((id) => kid.test(id)) ||
    new Set(subscription).size !== subscription.length ||
    new Set(stops).size !== stops.length ||
    recent.metricIds.includes(input.start.id) ||
    (orders !== undefined &&
      (orders.metricIds.length < 1 ||
        orders.metricIds.length > 5 ||
        !orders.metricIds.every((id) => kid.test(id)) ||
        new Set(orders.metricIds).size !== orders.metricIds.length ||
        !Number.isInteger(orders.least) ||
        orders.least < 0 ||
        orders.least > 100 ||
        (orders.most === null
          ? orders.least < 1
          : orders.most !== orders.least))) ||
    (input.restock === true && input.start.type !== 'metric') ||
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
    (recent.metricIds.length > 0 &&
      recent.days * 24 * 60 <= (waits.at(-1) ?? 0)) ||
    (input.reentryDays !== null &&
      (!Number.isInteger(input.reentryDays) ||
        input.reentryDays < 0 ||
        input.reentryDays > 365)) ||
    input.emails.length < 1 ||
    messages.length > 6 ||
    typeof input.smartSending !== 'boolean' ||
    (input.textSmartSending !== undefined &&
      typeof input.textSmartSending !== 'boolean') ||
    !input.emails.every(
      (e, i, all) =>
        Number.isInteger(e.afterHours) &&
        Number.isInteger(e.afterMinutes ?? 0) &&
        (e.afterMinutes ?? 0) >= 0 &&
        (e.afterMinutes ?? 0) < 60 &&
        // In their own order: the templates belong to them by place.
        (i === 0 ||
          e.afterHours * 60 + (e.afterMinutes ?? 0) >
            all[i - 1]!.afterHours * 60 + (all[i - 1]!.afterMinutes ?? 0))
    ) ||
    !texts.every(
      (t) =>
        Number.isInteger(t.afterHours) &&
        t.afterHours >= 0 &&
        Number.isInteger(t.afterMinutes ?? 0) &&
        (t.afterMinutes ?? 0) >= 0 &&
        (t.afterMinutes ?? 0) < 60 &&
        isTextBody(t.body)
    ) ||
    // A back in stock email comes first: a text would not wait for it.
    (input.restock === true && messages[0]?.text !== null) ||
    !waits.every(
      (at, i) =>
        Number.isInteger(at) &&
        at >= 0 &&
        at <= longestWait * 60 &&
        (i === 0 || at > waits[i - 1]!)
    ) ||
    (input.test !== undefined &&
      (input.test.emails.length !== input.emails.length ||
        (input.test.texts ?? []).length !== texts.length ||
        !(input.test.texts ?? []).every(isTextBody))) ||
    ![...input.emails, ...(input.test?.emails ?? [])].every(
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
  // Klaviyo joins the groups with "and", and the rules in one with "or".
  const who = (channel: 'email' | 'sms') => ({
    condition_groups: [
      ...started.map((id) => ({
        conditions: [
          ...never(id, { operator: 'alltime' }).conditions,
          ...cancelled.map(cancelledOnce)
        ]
      })),
      ...upcoming.map((id) =>
        never(id, {
          operator: 'in-the-last',
          quantity: upcomingDays,
          unit: 'day'
        })
      ),
      agreed(channel)
    ]
  })
  const actions: Record<string, unknown>[] = []
  /** Every step of one version. Version B's are named after A's. */
  const version = (b?: NonNullable<JourneyFlowInput['test']>) => {
    const id = (step: string) => (b ? step.replace('gros-', 'gros-b-') : step)
    const name = (words: string) => (b ? `${words} B` : words)
    /** Where a step leads: to the wait before a message, or the message. */
    const into = (i: number) =>
      !messages[i]
        ? null
        : messages[i].at > (waits[i - 1] ?? 0)
          ? id(`gros-wait-${i + 1}`)
          : id(messages[i].id)
    messages.forEach((m, i) => {
      /** Its place among the emails, or among the texts. */
      const place = Number(m.id.slice(-1)) - 1
      const wait = m.at - (waits[i - 1] ?? 0)
      if (wait > 0)
        actions.push({
          temporary_id: id(`gros-wait-${i + 1}`),
          type: 'time-delay',
          links: { next: id(m.id) },
          data: delay(wait)
        })
      if (m.text) {
        actions.push({
          temporary_id: id(m.id),
          type: 'send-sms',
          links: { next: into(i + 1) },
          data: {
            message: {
              name: name(`Text ${m.id.slice(-1)}`),
              body: b?.texts?.[place] ?? m.text.body,
              shorten_links: true,
              // The store's name in front, and how to opt out at the end.
              add_org_prefix: true,
              add_opt_out_language: true,
              smart_sending_enabled: input.textSmartSending ?? true,
              sms_quiet_hours_enabled: true,
              transactional: false,
              additional_filters: who('sms')
            },
            status: 'draft'
          }
        })
        return
      }
      const e = { ...m.email!, ...b?.emails[place] }
      actions.push({
        temporary_id: id(m.id),
        type: 'send-email',
        links: { next: into(i + 1) },
        data: {
          message: {
            name: name(`Email ${m.id.slice(-1)}`),
            ...(input.fromEmail ? { from_email: input.fromEmail } : {}),
            ...(input.fromLabel ? { from_label: input.fromLabel } : {}),
            subject_line: e.subject,
            preview_text: e.preview,
            template_id: e.templateId,
            smart_sending_enabled: input.smartSending,
            transactional: false,
            additional_filters: who('email')
          },
          status: 'draft'
        }
      })
    })
    return into(0)
  }
  /** The step before everything else, and where it leads once that is known. */
  const back: Record<string, unknown> | null = input.restock
    ? {
        temporary_id: 'gros-back',
        type: 'back-in-stock-delay',
        links: { next: null }
      }
    : null
  if (back) actions.push(back)
  let start: string | null
  if (input.test) {
    const split: Record<string, unknown> = {
      temporary_id: 'gros-split',
      type: 'conditional-split',
      data: { profile_filter: splitFilter(50) }
    }
    actions.push(split)
    split.links = {
      next_if_true: version(),
      next_if_false: version(input.test)
    }
    start = 'gros-split'
  } else start = version()
  if (back) back.links = { next: start }
  return {
    data: {
      type: 'flow',
      attributes: {
        name: input.name,
        definition: {
          triggers: [{ type: input.start.type, id: input.start.id }],
          // Klaviyo joins the groups with "and": none of the stop events, and
          // the number of orders the flow is for.
          ...(stops.length || orders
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
                    ),
                    ...(orders?.metricIds ?? []).map((id) =>
                      orderCount(id, orders!)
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
