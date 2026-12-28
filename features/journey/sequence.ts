import type {
  FlowAction,
  FlowDefinition
} from '@/lib/providers/klaviyo/flow-definitions'
import { atWords } from './words'

/**
 * FLOW-101: one path through a flow. A split shows as a question; the
 * owner's choice (`Choices`, split id to way) decides which steps follow.
 * Pure: the page's address holds the choices.
 */

export type Choices = Record<string, string>
export type Message = Extract<FlowAction, { kind: 'message' }>
export type Row =
  | { kind: 'message'; at: string; message: Message }
  | {
      kind: 'split'
      split: Extract<FlowAction, { kind: 'split' }>
      chosen: string
    }
  | { kind: 'other'; id: string; words: string }
  /** The path ends right after a split: nothing is sent on it. */
  | { kind: 'end' }

const otherWords: Record<string, string> = {
  'update-profile': 'Updates the person in Klaviyo',
  'list-update': 'Updates a list',
  'send-webhook': 'Tells another app',
  'send-internal-alert': 'Emails your team',
  code: 'Runs code'
}

/** The next actions of one action, in order. */
export const nextOf = (a: FlowAction): (string | null)[] =>
  a.kind === 'split' ? a.ways.map((w) => w.next) : [a.next]

/** The messages that can follow from here, on any path. */
export function messagesFrom(
  flow: Pick<FlowDefinition, 'actions'>,
  start: string | null
): Message[] {
  const seen = new Set<string>()
  const found: Message[] = []
  const queue = [start]
  while (queue.length) {
    const action = flow.actions.get(queue.shift() ?? '')
    if (!action || seen.has(action.id)) continue
    seen.add(action.id)
    if (action.kind === 'message') found.push(action)
    queue.push(...nextOf(action))
  }
  return found
}

export function sequence(
  flow: Pick<FlowDefinition, 'actions' | 'entry'>,
  choices: Choices
): Row[] {
  const rows: Row[] = []
  const seen = new Set<string>()
  let hours = 0
  let exact = true
  let back = false
  let id = flow.entry
  for (;;) {
    const action = flow.actions.get(id ?? '')
    if (!action || seen.has(action.id)) break
    seen.add(action.id)
    if (action.kind === 'split') {
      const way =
        action.ways.find((w) => w.key === choices[action.id]) ??
        // Without a choice, the first way that sends something.
        action.ways.find((w) => messagesFrom(flow, w.next).length) ??
        action.ways[0]
      if (!way) break
      rows.push({ kind: 'split', split: action, chosen: way.key })
      id = way.next
      continue
    }
    if (action.kind === 'wait') {
      if (action.backInStock) back = true
      hours += action.hours
      exact &&= action.exact
    } else if (action.kind === 'message')
      rows.push({
        kind: 'message',
        at: exact
          ? atWords(hours)
          : hours > 0
            ? `${atWords(hours)} or later`
            : back
              ? 'Back in stock'
              : 'Later',
        message: action
      })
    else
      rows.push({
        kind: 'other',
        id: action.id,
        words: otherWords[action.type] ?? 'A step only Klaviyo shows'
      })
    id = action.next
  }
  if (rows.at(-1)?.kind === 'split') rows.push({ kind: 'end' })
  return rows
}

/** A step that tests two messages is a message, also when GROS cannot read it. */
const tests = ['ab-test', 'content-experiment']
/** Paths through one flow GROS follows before it says it is not sure. */
const maxVisits = 2000

/**
 * Every path's own first message, as the least hours until it. `unclear`:
 * the least hours until a step GROS does not know, or a wait it cannot measure,
 * that comes before a first message: that message, or one more, can come at any
 * time from then on. Null: GROS knows them all.
 */
export function firstMessages(
  flow: Pick<FlowDefinition, 'actions' | 'entry'>
): { hours: number[]; unclear: number | null } {
  const hours = new Set<number>()
  const seen = new Set<string>()
  const queue: [string | null, number][] = [[flow.entry, 0]]
  // A flow with no steps at all, or none GROS can start from.
  let unclear: number | null = flow.actions.has(flow.entry ?? '') ? null : 0
  const unsure = (at: number) => {
    unclear = Math.min(unclear ?? at, at)
  }
  for (let step = queue.pop(); step; step = queue.pop()) {
    const [id, at] = step
    if (id === null) continue
    const action = flow.actions.get(id)
    if (!action || seen.size >= maxVisits) {
      unsure(at)
      continue
    }
    if (seen.has(`${id} ${at}`)) continue
    seen.add(`${id} ${at}`)
    if (
      action.kind === 'message' ||
      (action.kind === 'other' && tests.includes(action.type))
    ) {
      hours.add(at)
      continue
    }
    if (action.kind === 'other' && !otherWords[action.type]) unsure(at)
    if (action.kind === 'split' && !action.ways.length) unsure(at)
    if (action.kind === 'wait' && action.unknown) unsure(at)
    const next = at + (action.kind === 'wait' ? action.hours : 0)
    queue.push(...nextOf(action).map((n): [string | null, number] => [n, next]))
  }
  return { hours: [...hours].sort((x, y) => x - y), unclear }
}

/** The least hours until the first message; null when it sends none. */
export const firstMessageHours = (flow: FlowDefinition): number | null =>
  firstMessages(flow).hours[0] ?? null

const part = /^[A-Za-z0-9_-]{1,64}$/
/** `split.way,split.way` from the page's address; anything else is dropped. */
export function parseChoices(value: unknown): Choices {
  if (typeof value !== 'string' || value.length > 2000) return {}
  return Object.fromEntries(
    value.split(',').flatMap((pair) => {
      const [split, way, extra] = pair.split('.')
      return split && way && !extra && part.test(split) && part.test(way)
        ? [[split, way]]
        : []
    })
  )
}
export const choicesParam = (choices: Choices) =>
  Object.entries(choices)
    .map(([split, way]) => `${split}.${way}`)
    .join(',')

/** The message to open: the asked one if it is on this path. */
export function openMessage(rows: Row[], asked: unknown): Message | null {
  const messages = rows.flatMap((r) =>
    r.kind === 'message' ? [r.message] : []
  )
  return messages.find((m) => m.id === asked) ?? messages[0] ?? null
}

/** After choosing a way: the first message past that split, else the last before it. */
export function messageAfter(
  flow: Pick<FlowDefinition, 'actions' | 'entry'>,
  choices: Choices,
  splitId: string
): string | null {
  const rows = sequence(flow, choices)
  const at = rows.findIndex((r) => r.kind === 'split' && r.split.id === splitId)
  const ids = (some: Row[]) =>
    some.flatMap((r) => (r.kind === 'message' ? [r.message.id] : []))
  return ids(rows.slice(at + 1))[0] ?? ids(rows.slice(0, at)).at(-1) ?? null
}
