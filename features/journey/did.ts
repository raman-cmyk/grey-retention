import type { FlowDefinition } from '@/lib/providers/klaviyo/flow-definitions'
import type { FlowTotal } from '@/lib/providers/klaviyo/flow-totals'
import type { FlowResults } from './read'
import type { Message } from './sequence'

/**
 * What the messages of a flow did (FLOW-123), for the page and for GROS in
 * the chat beside it, so the two never say another number. Pure.
 */
export type Ready = Extract<FlowResults, { state: 'ready' }>

/** How many were sent by the messages that are in the flow now. */
export function sentNow(flow: Pick<FlowDefinition, 'actions'>, results: Ready) {
  if (!results.messages) return null
  let sent = 0
  for (const a of flow.actions.values()) {
    if (a.kind !== 'message') continue
    // Without its id, nobody can say what is missing.
    if (!a.messageId) return null
    sent += results.messages.get(a.messageId)?.sent ?? 0
  }
  return sent
}

/** Some of the total is of a removed message, or another version in a test. */
export function countsMore(
  flow: Pick<FlowDefinition, 'actions'>,
  results: Ready
): boolean {
  const now = sentNow(flow, results)
  return now !== null && now < results.total.sent
}

/**
 * One message: its numbers, nothing sent, or null when it is not known.
 * `mainOnly`: the other versions of a test have numbers of their own.
 */
export function messageDid(
  flow: Pick<FlowDefinition, 'actions'>,
  message: Pick<Message, 'messageId' | 'versions' | 'testing'>,
  results: Ready
): (FlowTotal & { mainOnly: boolean }) | null {
  if (!results.messages || !message.messageId) return null
  const tested = !!message.versions || message.testing
  const did = results.messages.get(message.messageId)
  if (did?.sent) return { ...did, mainOnly: tested }
  // Another version may have been sent, and when Klaviyo counted messages
  // but none that is here, nobody knows: never call that zero.
  return tested || (results.total.sent > 0 && !sentNow(flow, results))
    ? null
    : { sent: 0, delivered: 0, clicked: 0, sales: 0, mainOnly: false }
}
