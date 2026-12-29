import { z } from 'zod'
import { metricsPath, readPages, type MorePages } from './catalog'
import { KlaviyoError, type KlaviyoClient } from './client'

/**
 * FLOW-101: what a store's own flows do, read only (`flows:read`,
 * `metrics:read`, `events:read`). A flow's definition holds its triggers and
 * every action, linked by id: a split links to one action per answer. An
 * action or condition of a shape we do not know is kept as `other`, so a
 * flow is never shown as shorter than it is.
 */

const kid = /^[A-Za-z0-9_-]{1,64}$/
export const isFlowId = (value: string) => kid.test(value)
const words = (max: number) =>
  z
    .string()
    .nullish()
    .transform((v) => v?.trim().slice(0, max) || null)

export type Condition = Record<string, unknown> & { type: string }
/** Klaviyo joins the groups with "and", and the conditions in one with "or". */
export type ConditionGroups = Condition[][]
export type Way = {
  key: string
  /** The owner's own name for a path; null when Klaviyo has none. */
  name: string | null
  /** Who takes a path of a split with many; null on a yes or no. */
  rule: ConditionGroups | null
  /** The path of everyone no other path takes. */
  rest: boolean
  next: string | null
}
export type MessageStatus = 'live' | 'manual' | 'draft' | 'disabled'
export type FlowAction =
  | {
      kind: 'message'
      id: string
      channel: 'email' | 'text' | 'push' | 'whatsapp'
      status: MessageStatus
      /** Klaviyo's own name for the message. */
      name: string | null
      /** Who of this path gets it, when not everyone. */
      filters: ConditionGroups
      subject: string | null
      preview: string | null
      body: string | null
      templateId: string | null
      /** The message's own id (`id` is its step's); not in older copies. */
      messageId?: string | null
      /** Klaviyo is testing versions of it now: this is the main one. */
      testing: boolean
      /** Part of a test, running or not: its other versions are not read. */
      versions?: true
      next: string | null
    }
  | {
      kind: 'wait'
      id: string
      /** The least it takes, in hours. */
      hours: number
      /** False when it also waits for a day, a time or an event. */
      exact: boolean
      /** GROS cannot tell how long it takes: a date, a countdown, a new unit. */
      unknown?: true
      backInStock: boolean
      next: string | null
    }
  | {
      kind: 'split'
      id: string
      name: string | null
      rule: ConditionGroups | null
      ways: Way[]
    }
  | { kind: 'other'; id: string; type: string; next: string | null }

export type FlowTrigger = {
  type: string
  id: string | null
  /** Only some of its events start the flow: orders over 200. */
  filters: ConditionGroups
}
export type FlowDefinition = {
  id: string
  name: string
  status: 'live' | 'manual' | 'draft'
  triggers: FlowTrigger[]
  filters: ConditionGroups
  entry: string | null
  actions: Map<string, FlowAction>
  /** Klaviyo says it has no steps at all: it sends nothing. */
  empty?: true
}

export const flowDefinitionPath = (flowId: string) => {
  if (!isFlowId(flowId))
    throw new KlaviyoError('rejected', { endpoint: '/api/flows', status: 404 })
  return `/api/flows/${flowId}?additional-fields[flow]=definition&fields[flow]=name,status,archived,definition`
}

const text = (value: unknown) =>
  typeof value === 'string' && value ? value : null
const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
const list = (value: unknown) => (Array.isArray(value) ? value : [])

export function conditionGroups(filter: unknown): ConditionGroups {
  return list(record(filter).condition_groups)
    .map((group) =>
      list(record(group).conditions).map((c): Condition => {
        const condition = record(c)
        return { ...condition, type: text(condition.type) ?? 'unknown' }
      })
    )
    .filter((group) => group.length > 0)
}

const messageFields = z.object({
  name: words(200),
  subject_line: words(300),
  preview_text: words(300),
  title: words(300),
  body: words(2000),
  template_id: words(64)
})
const channels = {
  'send-email': 'email',
  'send-sms': 'text',
  'send-mobile-push': 'push',
  'send-whatsapp': 'whatsapp'
} as const

const unitHours: Record<string, number> = {
  minutes: 1 / 60,
  hours: 1,
  days: 24,
  weeks: 168
}

const yesNo = { rule: null, rest: false }
const statusOf = (value: unknown): MessageStatus =>
  value === 'live' || value === 'manual' || value === 'disabled'
    ? value
    : 'draft'

function actionOf(raw: unknown): FlowAction | null {
  const a = record(raw)
  const id = text(a.id)
  const type = text(a.type)
  if (!id || !type) return null
  const links = record(a.links)
  const data = record(a.data)
  const next = text(links.next)

  if (type === 'ab-test' || type === 'content-experiment') {
    const main = actionOf({ ...record(data.main_action), id })
    return main?.kind === 'message'
      ? {
          ...main,
          versions: true,
          testing: data.experiment_status === 'live',
          status: text(data.status) ? statusOf(data.status) : main.status,
          next
        }
      : { kind: 'other', id, type, next }
  }
  if (type in channels) {
    const message = record(data.message)
    const m = messageFields.safeParse(message)
    return {
      kind: 'message',
      id,
      channel: channels[type as keyof typeof channels],
      status: statusOf(data.status),
      name: m.success ? m.data.name : null,
      filters: conditionGroups(message.additional_filters),
      subject: m.success ? (m.data.subject_line ?? m.data.title) : null,
      preview: m.success ? m.data.preview_text : null,
      body: m.success ? m.data.body : null,
      templateId: m.success ? m.data.template_id : null,
      messageId: text(message.id),
      testing: false,
      next
    }
  }
  if (type === 'time-delay') {
    const unit = unitHours[text(data.unit) ?? 'days']
    const value = typeof data.value === 'number' ? data.value : null
    // Klaviyo's second value is the next unit down: 1 day and 4 hours.
    const extra =
      typeof data.secondary_value === 'number' ? data.secondary_value : 0
    const smaller = data.unit === 'hours' ? 1 / 60 : 1
    // "1 day, then until Monday at 9:00" takes a day or longer.
    const days = list(data.delay_until_weekdays).length
    const until = (days > 0 && days < 7) || !!text(data.delay_until_time)
    const known = unit !== undefined && value !== null
    return {
      kind: 'wait',
      id,
      hours: known ? value * unit + extra * smaller : 0,
      exact: known && !until,
      ...(known ? {} : { unknown: true as const }),
      backInStock: false,
      next
    }
  }
  if (
    type === 'target-date' ||
    type === 'countdown-delay' ||
    type === 'back-in-stock-delay'
  )
    return {
      kind: 'wait',
      id,
      hours: 0,
      exact: false,
      unknown: true,
      backInStock: type === 'back-in-stock-delay',
      next
    }
  if (type === 'multi-branch-split') {
    const ways = list(data.branches)
      .map(record)
      .filter((b) => text(b.branch_id))
      .sort((x, y) => Number(x.order ?? 0) - Number(y.order ?? 0))
      .map((b): Way => ({
        key: text(b.branch_id)!,
        name: text(b.name)?.slice(0, 80) ?? null,
        rule: conditionGroups(b.branch_filter),
        rest: b.is_else === true,
        next: text(record(b.links).next)
      }))
    return {
      kind: 'split',
      id,
      name: text(data.name)?.slice(0, 80) ?? null,
      rule: null,
      ways
    }
  }
  if (
    type === 'conditional-split' ||
    type === 'trigger-split' ||
    type === 'action-output-split'
  )
    return {
      kind: 'split',
      id,
      name: null,
      rule: conditionGroups(
        data.profile_filter ?? data.trigger_filter ?? data.action_output_filter
      ),
      ways: [
        { ...yesNo, key: 'yes', name: 'Yes', next: text(links.next_if_true) },
        { ...yesNo, key: 'no', name: 'No', next: text(links.next_if_false) }
      ]
    }
  return { kind: 'other', id, type, next }
}

const answer = z.object({
  data: z.object({
    type: z.literal('flow'),
    id: z.string().regex(kid),
    attributes: z.object({
      name: words(200),
      status: z.string().nullish(),
      archived: z.boolean().nullish(),
      definition: z.record(z.string(), z.unknown())
    })
  })
})

/** One flow with everything it does. Throws a KlaviyoError. */
export async function readFlowDefinition(
  client: KlaviyoClient,
  flowId: string
): Promise<FlowDefinition> {
  const path = flowDefinitionPath(flowId)
  const parsed = answer.safeParse(await client.get(path, 'flows:read'))
  if (!parsed.success)
    throw new KlaviyoError('invalid_response', { endpoint: '/api/flows' })
  const { id, attributes } = parsed.data.data
  const d = attributes.definition
  const status = attributes.status?.toLowerCase()
  return {
    id,
    name: attributes.name ?? 'Untitled flow',
    status: status === 'live' || status === 'manual' ? status : 'draft',
    triggers: list(d.triggers)
      .map(record)
      .map((t) => ({
        type: text(t.type) ?? 'unknown',
        id: text(t.id),
        filters: conditionGroups(t.trigger_filter)
      })),
    filters: conditionGroups(d.profile_filter),
    entry: text(d.entry_action_id),
    ...(Array.isArray(d.actions) && !d.actions.length
      ? { empty: true as const }
      : {}),
    actions: new Map(
      list(d.actions).flatMap((raw) => {
        const a = actionOf(raw)
        return a ? [[a.id, a] as const] : []
      })
    )
  }
}

export type NamedMetric = { id: string; name: string; from: string | null }

const metricRecord = z.object({
  type: z.literal('metric'),
  id: z.string().regex(kid),
  attributes: z.object({
    name: z.string().min(1).max(300),
    integration: z.object({ name: z.string().nullish() }).nullish()
  })
})

/** Every event the store sends to Klaviyo, by name. */
export async function readMetricNames(client: KlaviyoClient, more: MorePages) {
  return readPages(client, metricsPath, 'metrics:read', 10, more, (body) => {
    let skipped = 0
    const records = body.data.flatMap((raw): NamedMetric[] => {
      const m = metricRecord.safeParse(raw)
      if (!m.success) {
        skipped++
        return []
      }
      const { name, integration } = m.data.attributes
      return [{ id: m.data.id, name, from: integration?.name ?? null }]
    })
    return { records, skipped }
  })
}

export const lastEventPath = (metricId: string) => {
  if (!kid.test(metricId))
    throw new KlaviyoError('invalid_response', { endpoint: '/api/events' })
  return `/api/events?fields[event]=datetime&filter=equals(metric_id,"${metricId}")&page[size]=1&sort=-datetime`
}

const lastEvent = z.object({
  data: z.array(
    z.object({
      attributes: z.object({ datetime: z.iso.datetime({ offset: true }) })
    })
  )
})

/** When an event last arrived (its time only, never who), or null for never. */
export async function readLastEvent(client: KlaviyoClient, metricId: string) {
  const parsed = lastEvent.safeParse(
    await client.get(lastEventPath(metricId), 'events:read')
  )
  if (!parsed.success)
    throw new KlaviyoError('invalid_response', { endpoint: '/api/events' })
  return parsed.data.data[0]?.attributes.datetime ?? null
}
