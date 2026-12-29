import type { Route } from 'next'
import { ActionAnswers, ActionButton } from '@/components/gros/action'
import { buttonClasses, ButtonLink } from '@/components/gros/button'
import { Card } from '@/components/gros/card'
import { relativeTime } from '@/lib/brand-time'
import { cn } from '@/lib/utils'
import { checkSignal } from './actions'
import styles from './journey.module.css'
import { signals, startsFlows, subscription, type SignalState } from './map'
import { setupHref } from './parts'
import type { JourneyRead } from './read'

const states: Record<SignalState, [word: string, look: string]> = {
  missing: ['Needs you', 'bg-[var(--signal-soft)] text-[var(--signal-ink)]'],
  quiet: ['Quiet', 'bg-[var(--white)] text-[var(--ink)]'],
  unknown: ['Not checked', 'bg-[var(--white)] text-[var(--ink)]'],
  arriving: ['Arriving', 'bg-[var(--lime-soft)] text-[var(--forest)]']
}
const order = Object.keys(states) as SignalState[]

/** The events the store sends to Klaviyo; a flow can only start from one. */
export function SetupScreen({
  journey,
  now,
  asked
}: {
  journey: JourneyRead
  now: Date
  /** The signal the owner came to connect. */
  asked?: unknown
}) {
  const list = [...journey.signals].sort(
    (a, b) => order.indexOf(a.state) - order.indexOf(b.state)
  )
  const missing = list.filter((s) => s.state === 'missing')
  const open = missing.find((s) => s.key === asked) ?? missing[0]
  const n = missing.length
  return (
    <Card>
      <h1 className="type-title">
        {n
          ? `${n} signal${n === 1 ? ' is' : 's are'} missing`
          : list.every((s) => s.state === 'arriving')
            ? 'All signals arrive'
            : 'Signals from your store'}
      </h1>
      <p className="type-body mt-[var(--space-2)] text-[var(--stone)]">
        Flows start when Klaviyo gets these signals
      </p>
      <ActionAnswers first>
        <ul className="gros-rows mt-[var(--space-6)] flex flex-col">
          {list.map((signal) => {
            const { key, state, last } = signal
            const { name, source, fix } = signals[key]
            const starts = startsFlows(key)
            const ago = last ? relativeTime(last, now) : null
            const [word, look] = states[state]
            return (
              <li
                key={key}
                className="rounded-[var(--radius-md)] bg-[var(--mist)]"
              >
                <div className={styles.signal}>
                  <div>
                    <h2 className="type-body-strong">{name}</h2>
                    <p className="type-caption mt-0.5 text-[var(--stone)]">
                      {state === 'unknown'
                        ? 'Klaviyo did not answer. Open this page again soon'
                        : state === 'missing'
                          ? source
                          : `${source}, ${ago ? `last one ${ago}` : 'none so far'}`}
                    </p>
                  </div>
                  <p className="type-caption text-[var(--stone)]">
                    Can start {starts} flow{starts === 1 ? '' : 's'}
                  </p>
                  <p>
                    <span
                      className={cn(
                        'gros-status inline-flex items-center rounded-[var(--radius-pill)]',
                        look
                      )}
                    >
                      {word}
                    </span>
                  </p>
                  <div className={styles.rowEnd}>
                    {state === 'missing' && signal !== open ? (
                      <ButtonLink
                        href={`${setupHref}?signal=${key}` as Route}
                        label="Connect"
                        size="row"
                      />
                    ) : null}
                  </div>
                </div>
                {signal === open ? (
                  <div className="px-[var(--space-4)] pb-[var(--space-4)]">
                    <div className="flex flex-wrap items-center justify-between gap-[var(--space-5)] rounded-[var(--radius-sm)] bg-[var(--white)] p-[var(--space-5)]">
                      <ol className="type-body flex list-inside list-decimal flex-col gap-[var(--space-2)]">
                        <li>
                          {subscription(key)
                            ? 'Open the Klaviyo page in your subscription app'
                            : 'Open Integrations in Klaviyo'}
                        </li>
                        <li>{fix}</li>
                        <li>Come back and check</li>
                      </ol>
                      <div className="flex flex-wrap items-start gap-[var(--space-2)]">
                        {subscription(key) ? null : (
                          <a
                            href="https://www.klaviyo.com/integrations"
                            target="_blank"
                            rel="noreferrer"
                            className={buttonClasses('outline', 'row')}
                          >
                            Open Klaviyo
                          </a>
                        )}
                        <ActionButton
                          action={checkSignal}
                          label="Check now"
                          spokenLabel={name}
                          size="row"
                          fields={{ signal: key }}
                        />
                      </div>
                    </div>
                  </div>
                ) : null}
              </li>
            )
          })}
        </ul>
      </ActionAnswers>
    </Card>
  )
}
