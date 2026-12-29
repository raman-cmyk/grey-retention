import type { Route } from 'next'
import { Suspense, type ReactNode } from 'react'
import { Card } from '@/components/gros/card'
import { NavigationLink as Link } from '@/components/gros/navigation-link'
import { money, percent } from '@/features/results/results-screen'
import type { FlowDefinition } from '@/lib/providers/klaviyo/flow-definitions'
import type { FlowRange, FlowTotal } from '@/lib/providers/klaviyo/flow-totals'
import type { BuiltEmail } from './built'
import { RangeLinks } from './flows-browser'
import styles from './journey.module.css'
import { clickRate } from './live'
import { flowHref, Updating } from './parts'
import type { FlowResults } from './read'
import { sequence, type Message } from './sequence'
import { messageName } from './times'

/**
 * FLOW-123: what an open flow and each of its messages did. The numbers may
 * take a few seconds, so they come after the page and never hold it up.
 */
const count = (n: number) => new Intl.NumberFormat('en-US').format(n)
type Read = Promise<FlowResults>

/** The flow as Klaviyo has it; null when it could not be read. */
type Flow = FlowDefinition | Promise<FlowDefinition | null>

export function ResultsCard({
  path,
  flow,
  built,
  range,
  read
}: {
  /** The page it is on. */
  path: string
  flow: Flow
  /** Its messages in GROS, for a flow GROS built. */
  built?: BuiltEmail[]
  range: FlowRange
  read: Read
}) {
  return (
    <Card size="small" label="Flow results">
      <div className="flex min-h-[52px] flex-wrap items-center justify-between gap-[var(--space-4)]">
        <RangeLinks range={range} path={path} />
        <Suspense
          key={range}
          fallback={
            <p role="status" className="type-body text-[var(--stone)]">
              Asking Klaviyo for the numbers
            </p>
          }
        >
          <Totals read={read}>
            <Suspense fallback={null}>
              <Remark flow={flow} built={built} range={range} read={read} />
            </Suspense>
          </Totals>
        </Suspense>
      </div>
    </Card>
  )
}

async function Totals({ read, children }: { read: Read; children: ReactNode }) {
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
      {children}
    </div>
  )
}

/** What the totals hold, once the flow itself is read: it may take longer. */
async function Remark({
  flow,
  built,
  range,
  read
}: {
  flow: Flow
  built?: BuiltEmail[]
  range: FlowRange
  read: Read
}) {
  const [results, now] = await Promise.all([read, flow])
  if (results.state === 'none' || !now) return null
  const changed = built && !sameMessages(now, built)
  if (!changed && !countsMore(now, results)) return null
  return (
    <p className="type-caption mt-1 text-[var(--stone)]">
      {changed ? (
        <>
          This flow was changed in Klaviyo.{' '}
          <Link
            href={`${flowHref(now.id)}?days=${range}` as Route}
            className="underline"
          >
            See each message
          </Link>
        </>
      ) : (
        'Also counts removed messages and other versions in a test'
      )}
    </p>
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

/**
 * FLOW-124: the messages of a flow GROS built, as Klaviyo has them now and in
 * the same order. Null when somebody changed which messages it has: then
 * nobody can say which number belongs to which message here. GROS names a
 * message ("Text 1") when it saves the flow (journey-flow.ts).
 */
export function sameMessages(
  flow: Pick<FlowDefinition, 'actions' | 'entry'>,
  built: Pick<BuiltEmail, 'channel' | 'position'>[]
): Message[] | null {
  const rows = sequence(flow, {})
  const found = rows.flatMap((r) => (r.kind === 'message' ? [r.message] : []))
  return rows.some((r) => r.kind === 'split') ||
    found.length !== built.length ||
    [...flow.actions.values()].filter((a) => a.kind === 'message').length !==
      built.length ||
    found.some((m, i) => {
      const mine = built[i]!
      return (
        m.channel !== (mine.channel ?? 'email') ||
        // Also one without a name: GROS always gives one.
        m.name !== messageName(mine, built)
      )
    })
    ? null
    : found
}

/** What one message of a flow GROS built did, in one line. */
export function BuiltNumbers({
  range,
  ...props
}: BuiltLine & { range: FlowRange }) {
  return (
    <Suspense key={range} fallback={null}>
      <BuiltLine {...props} />
    </Suspense>
  )
}
type BuiltLine = {
  flow: Promise<FlowDefinition | null>
  built: BuiltEmail[]
  /** Its place among them. */
  place: number
  read: Read
}
async function BuiltLine({ flow, built, place, read }: BuiltLine) {
  const [now, results] = await Promise.all([flow, read])
  const message = now && sameMessages(now, built)?.[place]
  return message ? messageLine(now, message, results) : null
}
