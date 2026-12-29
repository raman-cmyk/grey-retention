import type { Route } from 'next'
import { Suspense } from 'react'
import { GitFork } from 'lucide-react'
import { buttonClasses } from '@/components/gros/button'
import { Card } from '@/components/gros/card'
import { NavigationLink as Link } from '@/components/gros/navigation-link'
import { cn } from '@/lib/utils'
import type { KlaviyoClient } from '@/lib/providers/klaviyo/client'
import type {
  FlowDefinition,
  NamedMetric
} from '@/lib/providers/klaviyo/flow-definitions'
import { BackLink } from './back-to-list'
import { signalOf, signals } from './map'
import styles from './journey.module.css'
import { ChannelIcon, channelNames, FlowStatus, journeyHref } from './parts'
import { emailDesign } from './email-design'
import {
  choicesParam,
  messageAfter,
  openMessage,
  sequence,
  type Choices,
  type Message
} from './sequence'
import { filterWords, splitQuestion, wayWords } from './words'

const others: Record<string, string> = {
  list: 'Joins a list',
  segment: 'Enters a segment',
  date: 'A date comes up',
  'price-drop': 'A price drops',
  'low-inventory': 'Stock runs low'
}
function startWords(flow: FlowDefinition, metrics: NamedMetric[]) {
  const trigger = flow.triggers[0]
  const metric = metrics.find((m) => m.id === trigger?.id)
  const key = metric ? signalOf(metric) : null
  if (key) return signals[key].name
  return metric?.name ?? others[trigger?.type ?? ''] ?? 'Starts in Klaviyo'
}

/** The address of one path and one message of a flow. */
export function flowStateHref(
  flowId: string,
  choices: Choices,
  message: string | null
) {
  const q = new URLSearchParams()
  if (Object.keys(choices).length) q.set('path', choicesParam(choices))
  if (message) q.set('message', message)
  const query = q.toString()
  return `/journey/${flowId}${query ? `?${query}` : ''}` as Route
}

/** One flow: its sequence on the left, the open message beside it. */
export function FlowScreen({
  flow,
  metrics,
  client,
  choices,
  asked
}: {
  flow: FlowDefinition
  metrics: NamedMetric[]
  client: KlaviyoClient
  choices: Choices
  asked: unknown
}) {
  const names = new Map(metrics.map((m) => [m.id, m.name]))
  const metricName = (id: string) => names.get(id) ?? null
  const rows = sequence(flow, choices)
  const open = openMessage(rows, asked)
  const filters = filterWords(flow.filters, metricName)
  const starts = filterWords(flow.triggers[0]?.filters ?? [], metricName)
  const only = open ? filterWords(open.filters, metricName) : []
  const at = rows.find((r) => r.kind === 'message' && r.message === open)
  return (
    <>
      <section
        aria-label="Flow"
        className={cn(
          'flex flex-wrap items-center justify-between gap-[var(--space-4)] rounded-[var(--radius-lg)] px-[var(--space-7)] py-[var(--space-4)]',
          flow.status === 'live' ? 'bg-[var(--lime-soft)]' : 'bg-[var(--white)]'
        )}
      >
        <div className="flex min-w-0 flex-wrap items-center gap-[var(--space-3)]">
          <h1 className="type-page-title break-words">{flow.name}</h1>
          <FlowStatus status={flow.status} />
        </div>
        <div className="flex flex-wrap gap-[var(--space-2)]">
          <BackLink
            href={journeyHref}
            className={buttonClasses('outline', 'row')}
          >
            Back
          </BackLink>
          <a
            href={`https://www.klaviyo.com/flow/${flow.id}/edit`}
            target="_blank"
            rel="noreferrer"
            className={buttonClasses('main', 'row')}
          >
            Open in Klaviyo
          </a>
        </div>
      </section>
      <div className={styles.flow}>
        <Card size="small">
          <h2 className="type-page-title">{startWords(flow, metrics)}</h2>
          {starts.length ? (
            <p className="type-label mt-1 break-words text-[var(--stone)]">
              Only if: {starts.join(', and ')}
            </p>
          ) : null}
          <ol
            aria-label="Sequence"
            className={cn(
              styles.steps,
              'mt-[var(--space-4)] flex flex-col gap-1'
            )}
          >
            {rows.map((row, i) => {
              if (row.kind === 'message') {
                const m = row.message
                // In a live flow, a message that is not on says so.
                const off =
                  flow.status !== 'live' || m.status === 'live'
                    ? null
                    : m.status === 'manual'
                      ? 'Manual'
                      : 'Off'
                return (
                  <li key={m.id}>
                    <Link
                      href={flowStateHref(flow.id, choices, m.id)}
                      scroll={false}
                      aria-current={m === open ? 'true' : undefined}
                      aria-label={`${channelNames[m.channel]}, ${row.at}: ${titleOf(m)}${off ? `, ${off}` : ''}`}
                      className={styles.message}
                    >
                      <ChannelIcon channel={m.channel} />
                      <span className="min-w-0 flex-1">
                        <span className="type-label flex justify-between gap-2 font-semibold">
                          {row.at}
                          {off ? <span>{off}</span> : null}
                        </span>
                        <span className="type-caption block truncate text-[var(--stone)]">
                          {titleOf(m)}
                        </span>
                      </span>
                    </Link>
                  </li>
                )
              }
              if (row.kind === 'split') {
                const question = splitQuestion(row.split, metricName)
                return (
                  <li key={row.split.id} className={styles.split}>
                    <p className="type-label mb-2 flex items-start gap-2 font-semibold break-words">
                      <GitFork
                        aria-hidden
                        size={18}
                        className="mt-px shrink-0 rotate-180"
                      />
                      {question}
                    </p>
                    <div
                      role="group"
                      aria-label={question}
                      className="flex flex-wrap gap-1.5"
                    >
                      {row.split.ways.map((way, place) => {
                        const next = { ...choices, [row.split.id]: way.key }
                        return (
                          <Link
                            key={way.key}
                            href={flowStateHref(
                              flow.id,
                              next,
                              messageAfter(flow, next, row.split.id)
                            )}
                            scroll={false}
                            aria-current={
                              way.key === row.chosen ? 'true' : undefined
                            }
                            className={styles.way}
                          >
                            {wayWords(way, place + 1, metricName)}
                          </Link>
                        )
                      })}
                    </div>
                  </li>
                )
              }
              return (
                <li
                  key={row.kind === 'other' ? row.id : `end-${i}`}
                  className="type-label px-3 py-2 text-[var(--stone)]"
                >
                  {row.kind === 'other'
                    ? row.words
                    : 'Nothing more is sent here'}
                </li>
              )
            })}
          </ol>
          {filters.length ? (
            <details className="mt-[var(--space-4)] px-3">
              <summary className="type-label min-h-11 cursor-pointer content-center font-semibold">
                Profile filters {filters.length}
              </summary>
              <ul className="type-label flex flex-col gap-1.5 pb-2 text-[var(--stone)]">
                {filters.map((f, i) => (
                  <li key={i}>{f}</li>
                ))}
              </ul>
            </details>
          ) : null}
        </Card>
        <Card size="small">
          {open ? (
            <>
              <h2 className="type-page-title">
                {at?.kind === 'message' ? `${at.at}, ` : ''}
                {channelNames[open.channel].toLowerCase()}
              </h2>
              {only.length ? (
                <p className="type-label mt-1 break-words text-[var(--stone)]">
                  Only if: {only.join(', and ')}
                </p>
              ) : null}
              {open.testing ? (
                <p className="type-caption text-[var(--stone)]">
                  Klaviyo is testing versions of this. This is the main one
                </p>
              ) : null}
              {open.channel === 'email' ? (
                <>
                  <p className="type-body-strong mt-[var(--space-3)] break-words">
                    {open.subject ?? 'No subject yet'}
                  </p>
                  {open.preview ? (
                    <p className="type-caption break-words text-[var(--stone)]">
                      {open.preview}
                    </p>
                  ) : null}
                </>
              ) : null}
              <div className={cn(styles.stagePreview, 'mt-[var(--space-4)]')}>
                {open.channel === 'email' ? (
                  <Suspense
                    key={open.id}
                    fallback={
                      <p role="status" className="type-body">
                        Opening the email
                      </p>
                    }
                  >
                    <EmailDesign
                      client={client}
                      message={open}
                      here={flowStateHref(flow.id, choices, open.id)}
                    />
                  </Suspense>
                ) : (
                  <p className={cn(styles.text, 'type-body')}>
                    {open.body ??
                      (open.channel === 'whatsapp'
                        ? 'Open Klaviyo to see this message'
                        : 'No words yet')}
                  </p>
                )}
              </div>
            </>
          ) : (
            <p className="type-body text-[var(--stone)]">
              This path sends no messages
            </p>
          )}
        </Card>
      </div>
    </>
  )
}

const titleOf = (m: Message) =>
  (m.channel === 'email' ? m.subject : (m.body ?? m.subject)) ??
  m.name ??
  (m.channel === 'email' ? 'No subject yet' : 'No words yet')

/** The store's own email, cleaned on the server and shown without scripts. */
async function EmailDesign({
  client,
  message,
  here
}: {
  client: KlaviyoClient
  message: Message
  here: Route
}) {
  const design = await emailDesign(client, message)
  return 'html' in design ? (
    <div className="flex w-full flex-col items-center gap-2">
      <iframe
        title={message.subject ?? 'Email'}
        sandbox=""
        referrerPolicy="no-referrer"
        srcDoc={design.html}
        className={styles.design}
      />
      {design.cut ? (
        <p className="type-caption text-[var(--stone)]">
          This email is very long. Open Klaviyo to see the end
        </p>
      ) : null}
    </div>
  ) : (
    <div className="flex flex-col items-center gap-[var(--space-3)] text-center">
      <p className="type-body text-[var(--stone)]">{design.missing}</p>
      {design.retry ? (
        <Link href={here} scroll={false} className={buttonClasses('quiet')}>
          Try again
        </Link>
      ) : null}
    </div>
  )
}
