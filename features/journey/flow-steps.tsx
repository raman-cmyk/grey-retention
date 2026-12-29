import type { ReactNode } from 'react'
import type { Route } from 'next'
import { GitFork } from 'lucide-react'
import { NavigationLink as Link } from '@/components/gros/navigation-link'
import { cn } from '@/lib/utils'
import type { FlowDefinition } from '@/lib/providers/klaviyo/flow-definitions'
import styles from './journey.module.css'
import { ChannelIcon, channelNames } from './parts'
import { messageAfter, type Choices, type Message, type Row } from './sequence'
import { splitQuestion, wayWords } from './words'

export const titleOf = (m: Message) =>
  (m.channel === 'email' ? m.subject : (m.body ?? m.subject)) ??
  m.name ??
  (m.channel === 'email' ? 'No subject yet' : 'No words yet')

/** In a live flow, a message that is not on says so. */
export const offWord = (flow: FlowDefinition, m: Message) =>
  flow.status !== 'live' || m.status === 'live'
    ? null
    : m.status === 'manual'
      ? 'Manual'
      : 'Off'

/** One path through a flow, step by step; a split asks which way to show. */
export function FlowSteps({
  flow,
  rows,
  open,
  choices,
  metricName,
  href,
  changed,
  numbers
}: {
  flow: FlowDefinition
  rows: Row[]
  open: Message | null
  choices: Choices
  metricName: (id: string) => string | null
  href: (choices: Choices, message: string | null) => Route
  /** What the draft changes about a message, in a word or two. */
  changed?: (message: Message, at: string) => string | null
  /** What a message did, in one line (FLOW-123). */
  numbers?: (message: Message) => ReactNode
}) {
  return (
    <ol
      aria-label="Sequence"
      className={cn(styles.steps, 'mt-[var(--space-4)] flex flex-col gap-1')}
    >
      {rows.map((row, i) => {
        if (row.kind === 'message') {
          const m = row.message
          const news = changed?.(m, row.at) ?? null
          const mark = news ?? offWord(flow, m)
          return (
            <li key={m.id}>
              <Link
                href={href(choices, m.id)}
                scroll={false}
                aria-current={m === open ? 'true' : undefined}
                aria-label={`${channelNames[m.channel]}, ${row.at}: ${titleOf(m)}${mark ? `, ${mark}` : ''}`}
                aria-describedby={numbers ? `did-${m.id}` : undefined}
                className={styles.message}
              >
                <ChannelIcon channel={m.channel} />
                <span className="min-w-0 flex-1">
                  <span className="type-label flex justify-between gap-2 font-semibold">
                    {row.at}
                    {mark ? (
                      <span className={news ? 'text-[var(--forest)]' : ''}>
                        {mark}
                      </span>
                    ) : null}
                  </span>
                  <span className="type-caption block truncate text-[var(--stone)]">
                    {titleOf(m)}
                  </span>
                  {numbers ? (
                    <span
                      id={`did-${m.id}`}
                      className="type-caption block min-h-[1lh] truncate"
                    >
                      {numbers(m)}
                    </span>
                  ) : null}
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
                      href={href(next, messageAfter(flow, next, row.split.id))}
                      scroll={false}
                      aria-current={way.key === row.chosen ? 'true' : undefined}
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
            {row.kind === 'other' ? row.words : 'Nothing more is sent here'}
          </li>
        )
      })}
    </ol>
  )
}
