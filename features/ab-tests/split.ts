import type { FlowDefinition } from '@/lib/providers/klaviyo/flow-definitions'
import type { FlowTotal } from '@/lib/providers/klaviyo/flow-totals'
import { messagesFrom, type Message } from '@/features/journey/sequence'
import { swapLine, type FlowChangeB } from './change'
import type { SideCounts } from './fair'

/**
 * ABT-001: GROS's random split in a flow as Klaviyo has it now. Pure. It is
 * the flow's only split, right at its start (after the wait for a product to
 * be back), and asks for nothing but a random part of the people. Version A
 * is its "yes" way.
 */
export type FlowSplit = {
  /** The split step's id. */
  id: string
  /** How many of 100 go to version A. */
  percent: number
  a: Message[]
  b: Message[]
}

export function splitOf(
  flow: Pick<FlowDefinition, 'actions' | 'entry'>
): FlowSplit | null {
  const actions = [...flow.actions.values()]
  if (actions.filter((x) => x.kind === 'split').length !== 1) return null
  let first = flow.actions.get(flow.entry ?? '')
  if (first?.kind === 'wait' && first.backInStock)
    first = flow.actions.get(first.next ?? '')
  if (first?.kind !== 'split') return null
  const [group, ...groups] = first.rule ?? []
  const [rule, ...rules] = group ?? []
  if (
    groups.length ||
    rules.length ||
    rule?.type !== 'profile-sample' ||
    typeof rule.percentage !== 'number'
  )
    return null
  const way = (key: string) =>
    first.ways.find((w) => w.key === key)?.next ?? null
  const a = messagesFrom(flow, way('yes'))
  const b = messagesFrom(flow, way('no'))
  // The two ways must not come together again: then nobody can say which
  // version a message's numbers belong to.
  return a.length && b.length && !a.some((m) => b.includes(m))
    ? { id: first.id, percent: rule.percentage, a, b }
    : null
}

const none: FlowTotal = {
  sent: 0,
  delivered: 0,
  clicked: 0,
  sales: 0,
  ordered: 0
}

/**
 * What both versions did. A person who goes through the flow counts once,
 * at the message of their side that most people got. Null when a number is missing: unknown is never zero.
 */
export function sideCounts(
  split: Pick<FlowSplit, 'a' | 'b'>,
  totals: ReadonlyMap<string, FlowTotal> | null,
  goal: 'orders' | 'clicks'
): SideCounts | null {
  if (!totals) return null
  const side = (messages: Message[]) => {
    // Klaviyo leaves out a message that was not sent yet.
    const did = messages.map((m) =>
      m.messageId ? (totals.get(m.messageId) ?? none) : null
    )
    if (did.some((d) => d === null)) return null
    const all = did as FlowTotal[]
    // A subject test is about the first email, also after a text.
    const email = messages.findIndex((m) => m.channel === 'email')
    const people =
      goal === 'clicks'
        ? all[email]?.sent
        : // Fewer people can get a first text than the emails after it.
          Math.max(...all.map((d) => d.sent))
    if (people === undefined) return null
    const goals =
      goal === 'clicks'
        ? all[email]!.clicked
        : all.reduce<number | null>(
            (sum, d) =>
              sum === null || d.ordered === undefined ? null : sum + d.ordered,
            0
          )
    return goals === null
      ? null
      : {
          people,
          // One person can order after two messages.
          goals: Math.min(goals, people),
          sales: all.reduce((sum, d) => sum + d.sales, 0)
        }
  }
  const a = side(split.a)
  const b = side(split.b)
  return a && b ? { a, b } : null
}

/**
 * Both versions still say what the test is about. False once a message was
 * added, taken out or got another subject on one side in Klaviyo.
 */
export function sameTest(
  { a, b }: Pick<FlowSplit, 'a' | 'b'>,
  change: FlowChangeB
): boolean {
  if (a.length !== b.length) return false
  const first = a.findIndex((m) => m.channel === 'email')
  return a.every((m, i) => {
    const other = b[i]!
    if (other.channel !== m.channel) return false
    const [mine, theirs] = [
      m.subject?.trim() ?? '',
      other.subject?.trim() ?? ''
    ]
    if (change.kind === 'subject')
      return theirs === (i === first ? change.subject : mine)
    const swapped = swapLine(mine, change)
    return 'words' in swapped && swapped.words === theirs
  })
}
