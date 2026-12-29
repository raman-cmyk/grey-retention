import { z } from 'zod'
import type {
  FlowAction,
  FlowDefinition
} from '@/lib/providers/klaviyo/flow-definitions'
import { messagesFrom, nextOf, type Message } from '../sequence'
import { atWords, lasting } from '../words'
import { emailEdit } from './email-edit'

/**
 * FLOW-EDIT-001: the changes the owner asked for in a flow that is in their
 * Klaviyo, before they are pushed. Each one says what it was and what it
 * becomes, so GROS sees when Klaviyo changed in the meantime. Pure.
 */
const step = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/)
const words = z.string().max(4000).nullable()
const what = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('subject'),
    from: words,
    to: z.string().trim().min(1).max(300)
  }),
  z.object({
    kind: z.literal('preview'),
    from: words,
    to: z.string().trim().max(300)
  }),
  /** The words of a text message. */
  z.object({
    kind: z.literal('body'),
    from: words,
    to: z.string().trim().min(1).max(1600)
  }),
  z.object({
    kind: z.literal('status'),
    from: z.enum(['live', 'manual', 'draft', 'disabled']),
    to: z.enum(['live', 'draft'])
  }),
  z.object({
    kind: z.literal('wait'),
    from: z.int().min(0),
    to: z
      .int()
      .min(1)
      .max(365 * 1440)
  }),
  z.object({
    kind: z.literal('email'),
    /** The template it was asked for. */
    template: step,
    edits: z.array(emailEdit).min(1).max(60)
  })
])
export const liveChange = z.object({
  id: z.uuid(),
  /** Changes asked for in one message are taken back together. */
  ask: z.uuid(),
  /** What the owner said. */
  words: z.string().max(500),
  step,
  /** "Day 1 email", when it was asked. */
  place: z.string().max(80),
  label: z.string().max(400),
  /** The owner left it out of the push. */
  out: z.boolean(),
  what
})
export const liveChanges = z.array(liveChange).max(100)
export type LiveChange = z.infer<typeof liveChange>

const channelWords = {
  email: 'email',
  text: 'text',
  push: 'push message',
  whatsapp: 'WhatsApp message'
} as const

export type Place = { minutes: number; exact: boolean; name: string }
/** Each step's least time since the start, on the first path that reaches it. */
export function placesOf(flow: FlowDefinition): Map<string, Place> {
  const places = new Map<string, Place>()
  const queue: [string | null, number, boolean][] = [[flow.entry, 0, true]]
  for (let next = queue.shift(); next; next = queue.shift()) {
    const [id, minutes, exact] = next
    const action = flow.actions.get(id ?? '')
    if (!action || places.has(action.id)) continue
    places.set(action.id, {
      minutes,
      exact,
      name:
        action.kind === 'message'
          ? `${minutes > 0 ? atWords(minutes / 60) : exact ? 'First' : 'Later'} ${channelWords[action.channel]}`
          : ''
    })
    const wait = action.kind === 'wait' ? action : null
    queue.push(
      ...nextOf(action).map((n): [string | null, number, boolean] => [
        n,
        minutes + (wait ? Math.round(wait.hours * 60) : 0),
        exact && (!wait || wait.exact)
      ])
    )
  }
  return places
}

export const waitMinutes = (a: Extract<FlowAction, { kind: 'wait' }>) =>
  Math.round(a.hours * 60)

/** The message a wait holds back, as it is called. */
export function waitName(flow: FlowDefinition, waitId: string) {
  const wait = flow.actions.get(waitId)
  const first =
    wait?.kind === 'wait' ? messagesFrom(flow, wait.next)[0] : undefined
  return first ? (placesOf(flow).get(first.id)?.name ?? null) : null
}

/** What the page calls a change GROS can name by itself. */
export function labelOf(
  flow: FlowDefinition,
  id: string,
  change: Exclude<LiveChange['what'], { kind: 'email' }>
): string {
  switch (change.kind) {
    case 'subject':
      return `Subject: ${change.to}`
    case 'preview':
      return change.to ? `Preview text: ${change.to}` : 'No preview text'
    case 'body':
      return `New words: ${change.to}`
    case 'status':
      return change.to === 'live' ? 'Turned on' : 'Turned off'
    case 'wait': {
      const name = waitName(flow, id)
      return `Wait before ${name ? `the ${name}` : 'the next step'}: ${lasting(change.to)}, was ${lasting(change.from)}`
    }
  }
}

/** Klaviyo has this change's starting point no longer. */
export function isStale(flow: FlowDefinition, change: LiveChange): boolean {
  const action = flow.actions.get(change.step)
  const { what } = change
  if (!action) return true
  if (what.kind === 'wait')
    return (
      action.kind !== 'wait' ||
      !!action.unknown ||
      waitMinutes(action) !== what.from
    )
  if (action.kind !== 'message') return true
  switch (what.kind) {
    case 'subject':
      return action.subject !== what.from
    case 'preview':
      return action.preview !== what.from
    case 'body':
      return action.body !== what.from
    case 'status':
      return action.status !== what.from
    case 'email':
      return action.templateId !== what.template
  }
}

/** The changes a push would make now. */
export const goingOut = (flow: FlowDefinition, changes: LiveChange[]) =>
  changes.filter((c) => !c.out && !isStale(flow, c))

/**
 * One change a field: the last one asked for counts. Changes to an email's
 * design add up.
 */
export function inForce(changes: LiveChange[]): LiveChange[] {
  const last = new Map<string, string>()
  for (const c of changes)
    if (c.what.kind !== 'email') last.set(`${c.step}:${c.what.kind}`, c.id)
  return changes.filter(
    (c) =>
      c.what.kind === 'email' || last.get(`${c.step}:${c.what.kind}`) === c.id
  )
}

const noChange = ({ what }: LiveChange) =>
  what.kind !== 'email' && (what.to || null) === (what.from || null)
/** What Push does now: no field twice, and nothing that stays the same. */
export const toPush = (flow: FlowDefinition, changes: LiveChange[]) =>
  inForce(goingOut(flow, changes)).filter((c) => !noChange(c))

/** The flow as it will be. An email's design is made apart. */
export function withChanges(
  flow: FlowDefinition,
  changes: LiveChange[]
): FlowDefinition {
  const actions = new Map(flow.actions)
  for (const { step: id, what } of goingOut(flow, changes)) {
    const a = actions.get(id)!
    if (what.kind === 'wait' && a.kind === 'wait')
      actions.set(id, { ...a, hours: what.to / 60 })
    else if (
      a.kind === 'message' &&
      what.kind !== 'wait' &&
      what.kind !== 'email'
    )
      actions.set(id, { ...a, [what.kind]: what.to || null } as Message)
  }
  return { ...flow, actions }
}

export const emailEditsOf = (changes: LiveChange[], id: string) =>
  changes.flatMap((c) =>
    c.step === id && c.what.kind === 'email' ? c.what.edits : []
  )

/** The words the owner said and what became of them, one entry an ask. */
export function asksOf(changes: LiveChange[]) {
  const asks = new Map<
    string,
    { id: string; words: string; changes: LiveChange[] }
  >()
  for (const c of changes) {
    const ask = asks.get(c.ask)
    if (ask) ask.changes.push(c)
    else asks.set(c.ask, { id: c.ask, words: c.words, changes: [c] })
  }
  return [...asks.values()]
}
