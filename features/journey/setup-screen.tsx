import { Card } from '@/components/gros/card'
import { buttonClasses } from '@/components/gros/button'
import { relativeTime } from '@/lib/brand-time'
import { cn } from '@/lib/utils'
import { signals, type SignalState } from './map'
import type { JourneyRead } from './read'

const states: Record<SignalState, string> = {
  arriving: 'Arriving',
  quiet: 'Quiet',
  missing: 'Missing',
  unknown: 'Not checked'
}

/** The events the store sends to Klaviyo; a flow can only start from one. */
export function SetupScreen({
  journey,
  now
}: {
  journey: JourneyRead
  now: Date
}) {
  const needs = journey.signals.some((s) => s.state === 'missing')
  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-[var(--space-4)]">
        <div>
          <h2 className="type-heading">Signals from your store</h2>
          <p className="type-body text-[var(--stone)]">
            A flow starts when its signal reaches Klaviyo
          </p>
        </div>
        {needs ? (
          <a
            href="https://www.klaviyo.com/integrations"
            target="_blank"
            rel="noreferrer"
            className={buttonClasses('main', 'row')}
          >
            Connect in Klaviyo
          </a>
        ) : null}
      </div>
      <ul className="gros-rows mt-[var(--space-5)] flex flex-col">
        {journey.signals.map(({ key, state, last }) => {
          const ago = last ? relativeTime(last, now) : null
          return (
            <li
              key={key}
              className={cn(
                'flex flex-wrap items-center justify-between gap-[var(--space-4)] rounded-[var(--radius-md)] px-[var(--space-5)] py-[var(--space-3)]',
                state === 'arriving'
                  ? 'bg-[var(--lime-soft)]'
                  : 'bg-[var(--mist)]'
              )}
            >
              <div>
                <p className="type-body-strong">{signals[key].name}</p>
                <p className="type-caption text-[var(--stone)]">
                  {state === 'missing'
                    ? `Connect ${signals[key].source}`
                    : state === 'unknown'
                      ? 'Klaviyo did not answer. Open this page again soon'
                      : ago
                        ? `Last one ${ago}`
                        : 'None so far'}
                </p>
              </div>
              <span className="type-label">{states[state]}</span>
            </li>
          )
        })}
      </ul>
    </Card>
  )
}
