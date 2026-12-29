import { Suspense } from 'react'
import { Card } from '@/components/gros/card'
import { money, percent } from '@/features/results/results-screen'
import type { FlowDefinition } from '@/lib/providers/klaviyo/flow-definitions'
import type { FlowRange, FlowTotal } from '@/lib/providers/klaviyo/flow-totals'
import { RangeLinks } from './flows-browser'
import styles from './journey.module.css'
import { clickRate } from './live'
import { Updating } from './parts'
import type { FlowResults } from './read'
import type { Message } from './sequence'

/**
 * FLOW-123: what an open flow and each of its messages did. The numbers may
 * take a few seconds, so they come after the page and never hold it up.
 */
const count = (n: number) => new Intl.NumberFormat('en-US').format(n)
type Read = Promise<FlowResults>

export function ResultsCard({
  flow,
  range,
  read
}: {
  flow: FlowDefinition
  range: FlowRange
  read: Read
}) {
  return (
    <Card size="small" label="Flow results">
      <div className="flex min-h-[52px] flex-wrap items-center justify-between gap-[var(--space-4)]">
        <RangeLinks range={range} path={`/journey/${flow.id}`} />
        <Suspense
          key={range}
          fallback={
            <p role="status" className="type-body text-[var(--stone)]">
              Asking Klaviyo for the numbers
            </p>
          }
        >
          <Totals flow={flow} read={read} />
        </Suspense>
      </div>
    </Card>
  )
}

async function Totals({ flow, read }: { flow: FlowDefinition; read: Read }) {
  const results = await read
  if (results.state === 'none')
    return (
      <div>
        <Updating view={results} />
        <p className="type-body text-[var(--stone)]">{results.note}</p>
      </div>
    )
  const { total, currency } = results
  return (
    <div>
      <Updating view={results} />
      <dl className={styles.liveNumbers}>
        {[
          ['Sent', count(total.sent)],
          ['Clicked', percent(clickRate(total)) ?? 'None yet'],
          ['Sales', money(Math.round(total.sales), currency)]
        ].map(([name, value]) => (
          <div key={name} className="flex flex-col-reverse">
            <dt className="type-caption text-[var(--stone)]">{name}</dt>
            <dd className="type-heading">{value}</dd>
          </div>
        ))}
      </dl>
      {countsMore(flow, results) ? (
        <p className="type-caption mt-1 text-[var(--stone)]">
          Also counts removed messages and other versions in a test
        </p>
      ) : null}
    </div>
  )
}

type Ready = Extract<FlowResults, { state: 'ready' }>
/** How many were sent by the messages that are in the flow now. */
function sentNow(flow: Pick<FlowDefinition, 'actions'>, results: Ready) {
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

/** "264 sent · 12% clicked · $2,266"; null when it is not known. */
export function messageLine(
  flow: Pick<FlowDefinition, 'actions'>,
  message: Pick<Message, 'messageId' | 'versions' | 'testing'>,
  results: FlowResults
): string | null {
  if (results.state === 'none' || !results.messages || !message.messageId)
    return null
  // The other versions of a test have numbers of their own.
  const tested = message.versions || message.testing
  const did: FlowTotal | undefined = results.messages.get(message.messageId)
  if (!did?.sent)
    // Another version may have been sent, and when Klaviyo counted messages
    // but none that is here, nobody knows: never call that zero.
    return tested || (results.total.sent > 0 && !sentNow(flow, results))
      ? null
      : 'Nothing sent'
  const line = [
    `${count(did.sent)} sent`,
    `${percent(clickRate(did)) ?? 'none'} clicked`
  ]
  return tested
    ? `Main version: ${line.join(' · ')}`
    : [...line, money(Math.round(did.sales), results.currency)].join(' · ')
}

export function MessageNumbers(props: LineProps) {
  return (
    // A new range shows at once, without the old numbers.
    <Suspense key={props.range} fallback={null}>
      <Line {...props} />
    </Suspense>
  )
}
type LineProps = {
  flow: FlowDefinition
  message: Message
  range: FlowRange
  read: Read
}
async function Line({ flow, message, read }: LineProps) {
  return messageLine(flow, message, await read)
}
