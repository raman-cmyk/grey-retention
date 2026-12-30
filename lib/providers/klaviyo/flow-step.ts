import { z } from 'zod'
import { KlaviyoError } from './client'
import { splitFilter } from './journey-flow'

/**
 * FLOW-EDIT-001: one step of a flow the store already has in Klaviyo, read
 * as it is (`GET /api/flow-actions/{id}`) and sent back changed (`PATCH`,
 * Klaviyo's Update Flow Action, revision 2026-10-15). Klaviyo's docs do not
 * say whether a field that is left out is kept, so GROS always sends the
 * whole step as Klaviyo gave it, with only the named fields changed. Who
 * gets it, the sender, the links to other steps and everything else can not
 * be changed through here.
 */

const kid = /^[A-Za-z0-9_-]{1,64}$/
type Raw = Record<string, unknown>
const record = (value: unknown): Raw =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Raw)
    : {}

export const flowStepPath = (actionId: string) => {
  if (!kid.test(actionId))
    throw new KlaviyoError('rejected', { endpoint: '/api/flow-actions' })
  return `/api/flow-actions/${actionId}`
}

/** A step as Klaviyo gave it: its id, its type and everything it holds. */
export type FlowStep = Raw & { id: string; type: string; data: Raw }

const answer = z.object({
  data: z.object({
    type: z.literal('flow-action'),
    id: z.string().regex(kid),
    attributes: z.object({
      definition: z.looseObject({
        type: z.string(),
        data: z.record(z.string(), z.unknown())
      })
    })
  })
})

/** Klaviyo's answer to a read or a change of a step; throws when unreadable. */
export function flowStepOf(body: unknown, actionId: string): FlowStep {
  const read = answer.safeParse(body)
  if (!read.success || read.data.data.id !== actionId)
    throw new KlaviyoError('invalid_response', {
      endpoint: '/api/flow-actions'
    })
  return { ...read.data.data.attributes.definition, id: actionId }
}

/** 1 day and 4 hours: `{ unit: 'days', value: 1, secondary: 4 }`. */
export type Delay = {
  unit: 'days' | 'hours' | 'minutes'
  value: number
  /** In the next smaller unit; null when there is none. */
  secondary: number | null
}
export const maxDelayMinutes = 365 * 1440
export function delayOf(minutes: number): Delay {
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > maxDelayMinutes)
    throw new Error('Not a wait')
  // Klaviyo's second value is one unit down, so odd minutes need hours.
  if (minutes >= 1440 && minutes % 60 === 0)
    return {
      unit: 'days',
      value: Math.floor(minutes / 1440),
      secondary: (minutes % 1440) / 60 || null
    }
  if (minutes >= 60)
    return {
      unit: 'hours',
      value: Math.floor(minutes / 60),
      secondary: minutes % 60 || null
    }
  return { unit: 'minutes', value: minutes, secondary: null }
}

export type StepStatus = 'draft' | 'live' | 'manual' | 'disabled'
/** The only things of a step GROS can change. */
export type StepChange = {
  status?: StepStatus
  subject?: string
  preview?: string
  templateId?: string
  /** The words of a text message. */
  body?: string
  delay?: Delay
  /** ABT-001: who goes to version A at GROS's random split: all or nobody. */
  sample?: 0 | 100
}

/** A split that asks only for a random part of the people; null: another. */
export function sampleOf(step: FlowStep): number | null {
  if (step.type !== 'conditional-split') return null
  const groups = record(step.data.profile_filter).condition_groups
  const only = Array.isArray(groups) && groups.length === 1 ? groups[0] : null
  const conditions = record(only).conditions
  const rule =
    Array.isArray(conditions) && conditions.length === 1
      ? record(conditions[0])
      : null
  return rule?.type === 'profile-sample' && typeof rule.percentage === 'number'
    ? rule.percentage
    : null
}

const tests = ['ab-test', 'content-experiment']
export const isTest = (step: FlowStep) => tests.includes(step.type)

/** What GROS can change, as the step has it now. */
export function stepNow(step: FlowStep) {
  const main = isTest(step) ? record(step.data.main_action) : step
  const message = record(record(main.data).message)
  const text = (v: unknown) => (typeof v === 'string' ? v : null)
  const { unit, value, secondary_value: second } = step.data
  const size = { minutes: 1, hours: 60, days: 1440 }[String(unit ?? 'days')]
  return {
    /** The message itself, inside a test or not. */
    messageStep: text(main.id),
    /** Klaviyo's id of the message, not of the step. */
    messageId: text(message.id),
    channel:
      main.type === 'send-email'
        ? ('email' as const)
        : main.type === 'send-sms'
          ? ('text' as const)
          : null,
    /** A test of versions runs now. */
    testing: isTest(step) && step.data.experiment_status === 'live',
    status: (text(step.data.status) ?? 'draft') as StepStatus,
    subject: text(message.subject_line),
    preview: text(message.preview_text),
    templateId: text(message.template_id),
    body: text(message.body),
    minutes:
      step.type === 'time-delay' && typeof value === 'number' && size
        ? value * size +
          (typeof second === 'number'
            ? second * (unit === 'hours' ? 1 : 60)
            : 0)
        : null,
    delay:
      step.type === 'time-delay' && typeof value === 'number' && size
        ? ({
            unit: unit === 'minutes' || unit === 'hours' ? unit : 'days',
            value,
            secondary: typeof second === 'number' ? second : null
          } satisfies Delay)
        : null
  }
}

/** The step with only the named fields changed. */
export function changedStep(step: FlowStep, change: StepChange): FlowStep {
  const data: Raw = { ...step.data }
  const words =
    change.subject !== undefined ||
    change.preview !== undefined ||
    change.templateId !== undefined
  if (change.delay) {
    if (step.type !== 'time-delay') throw new Error('Not a wait')
    data.unit = change.delay.unit
    data.value = change.delay.value
    data.secondary_value = change.delay.secondary
  }
  if (change.sample !== undefined) {
    if (
      sampleOf(step) === null ||
      (change.sample !== 0 && change.sample !== 100)
    )
      throw new Error('Not a random split')
    data.profile_filter = splitFilter(change.sample)
  }
  if (words || change.body !== undefined) {
    // A step that tests versions: its message is a step of its own.
    if (step.type !== (words ? 'send-email' : 'send-sms'))
      throw new Error('Not this kind of message')
    if (words && change.body !== undefined) throw new Error('Not both')
    data.message = {
      ...record(data.message),
      ...(change.subject !== undefined ? { subject_line: change.subject } : {}),
      ...(change.preview !== undefined ? { preview_text: change.preview } : {}),
      ...(change.templateId !== undefined
        ? { template_id: change.templateId }
        : {}),
      ...(change.body !== undefined ? { body: change.body } : {})
    }
  }
  if (change.status) {
    if (!('status' in data)) throw new Error('This step has no status')
    data.status = change.status
  }
  return { ...step, data }
}

const patch = (step: FlowStep, relationships?: Raw) => ({
  data: {
    type: 'flow-action',
    id: step.id,
    attributes: { definition: step },
    ...(relationships ? { relationships } : {})
  }
})

export const flowStepBody = (step: FlowStep, change: StepChange) =>
  patch(changedStep(step, change))

/**
 * Which version of a running test is the main message: Klaviyo copies the
 * winner's content onto the main message, so this one changes nothing.
 * Null when GROS cannot tell.
 */
export function mainVersion(step: FlowStep): string | null {
  const main = record(step.data.main_action)
  const seen = (step: Raw) => {
    const m = record(record(step.data).message)
    return stable([m.template_id, m.subject_line, m.preview_text, m.body])
  }
  const versions = record(step.data.current_experiment).variations
  const all = (Array.isArray(versions) ? versions : []).map(record)
  const alike = all.filter((v) => seen(v) === seen(main))
  // Two versions alike: ending the test with the wrong one would stick.
  const found =
    all.find((v) => v.id === main.id) ??
    (alike.length === 1 ? alike[0] : undefined)
  return typeof found?.id === 'string' && kid.test(found.id) ? found.id : null
}

/**
 * Ends a running test of versions, with the main message as the winner
 * (Klaviyo: "Complete a flow A/B test").
 */
export function endTestBody(step: FlowStep, winner: string) {
  if (!isTest(step) || !kid.test(winner)) throw new Error('Not a test')
  const data: Raw = {
    ...step.data,
    experiment_status: 'completed',
    current_experiment: null
  }
  delete data.winning_variation_id
  delete data.concluded_experiment_id
  return patch(
    { ...step, data },
    { 'winning-variation': { data: { type: 'flow-action', id: winner } } }
  )
}

/**
 * The parts of a step GROS did not mean to change, to compare before and
 * after. Klaviyo gives a template its own id when it takes it in.
 */
export function restOf(step: FlowStep, changed: StepChange): string {
  const data: Raw = { ...step.data }
  if (changed.delay)
    for (const key of ['unit', 'value', 'secondary_value']) delete data[key]
  if (changed.status) delete data.status
  if (changed.sample !== undefined) delete data.profile_filter
  if (data.message) {
    const message = { ...record(data.message) }
    if (changed.subject !== undefined) delete message.subject_line
    if (changed.preview !== undefined) delete message.preview_text
    if (changed.templateId !== undefined) delete message.template_id
    if (changed.body !== undefined) delete message.body
    data.message = message
  }
  return stable({ type: step.type, links: step.links ?? null, data })
}
/** Same words for the same content, whatever the order; empty is absent. */
function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`
  if (value && typeof value === 'object')
    return `{${Object.entries(value)
      .filter(([, v]) => v !== null && v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([k, v]) => `${JSON.stringify(k)}:${stable(v)}`)
      .join(',')}}`
  return JSON.stringify(value ?? null)
}
