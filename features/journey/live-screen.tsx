import type { Route } from 'next'
import { ButtonLink } from '@/components/gros/button'
import { Card } from '@/components/gros/card'
import { NavigationLink as Link } from '@/components/gros/navigation-link'
import { money, percent } from '@/features/results/results-screen'
import type { FlowRange } from '@/lib/providers/klaviyo/flow-totals'
import { cn } from '@/lib/utils'
import styles from './journey.module.css'
import { clickRate, ranges, type LiveFlows, type LiveRow } from './live'
import { flowHref, FlowStatus, journeyHref, liveHref } from './parts'

const count = (n: number) => new Intl.NumberFormat('en-US').format(n)

/** FLOW-106: the flows that are on, with what Klaviyo counted for them. */
export function LiveScreen({
  live,
  range,
  currency,
  notes,
  retry
}: {
  live: LiveFlows
  range: FlowRange
  /** The Klaviyo account's; null: plain amounts. */
  currency: string | null
  /** Why there are no numbers, or what is missing from the list. */
  notes: string[]
  /** Offer to ask Klaviyo again. */
  retry: boolean
}) {
  const again = (
    <ButtonLink
      href={`${liveHref}?days=${range}` as Route}
      label="Try again"
      kind="outline"
      size="row"
    />
  )
  const { rows, total } = live
  if (!rows.length)
    return (
      <Card>
        {/* Only a whole list can say that nothing is live. */}
        <h1 className="type-title">
          {notes.length ? 'No live flow found' : 'No flow is live yet'}
        </h1>
        {notes.map((note) => (
          <p
            key={note}
            className="type-body mt-[var(--space-2)] text-[var(--stone)]"
          >
            {note}
          </p>
        ))}
        <div className="mt-[var(--space-6)]">
          {retry ? (
            again
          ) : (
            <ButtonLink href={journeyHref} label="Build flows" />
          )}
        </div>
      </Card>
    )
  return (
    <>
      <section
        aria-label="Flow results"
        className="flex flex-col gap-[var(--space-7)] rounded-[var(--radius-lg)] bg-[var(--lime)] p-[var(--space-8)] text-[var(--ink)]"
      >
        <nav
          aria-label="Date range"
          className="flex flex-wrap gap-[var(--space-2)]"
        >
          {ranges.map((days) => (
            <Link
              key={days}
              href={`${liveHref}?days=${days}` as Route}
              // A click on each one costs a question Klaviyo allows few of.
              prefetch={false}
              scroll={false}
              aria-current={days === range ? 'true' : undefined}
              className={cn(
                'inline-flex min-h-11 items-center rounded-[var(--radius-pill)] px-[18px] text-[16px] font-semibold',
                days === range
                  ? 'bg-[var(--forest)] text-[var(--white)]'
                  : 'bg-[var(--lime-soft)] text-[var(--ink)]'
              )}
            >
              {days} days
            </Link>
          ))}
        </nav>
        <dl className="flex flex-wrap items-end gap-x-[72px] gap-y-[var(--space-6)]">
          {total ? (
            <>
              <div>
                <dt className="type-body-strong">
                  Sales from live flows, last {range} days
                </dt>
                <dd className="type-number-xl mt-[var(--space-3)]">
                  {money(Math.round(total.sales), currency)}
                </dd>
              </div>
              <Total name="Messages sent" value={count(total.sent)} />
            </>
          ) : null}
          <Total name="Flows live" value={count(rows.length)} />
        </dl>
        {notes.length ? (
          <div className="flex flex-wrap items-center gap-[var(--space-4)]">
            <div>
              {notes.map((note) => (
                <p key={note} className="type-body">
                  {note}
                </p>
              ))}
            </div>
            {retry ? again : null}
          </div>
        ) : null}
      </section>
      <Card>
        <h1 className="type-number-md">Live flows</h1>
        {total ? (
          <p className="type-caption mt-[var(--space-2)] text-[var(--stone)]">
            Sales as Klaviyo counts them
          </p>
        ) : null}
        <ul className="gros-rows mt-[var(--space-5)] flex flex-col">
          {rows.map((row) => (
            <Row key={row.id} row={row} currency={currency} />
          ))}
        </ul>
      </Card>
    </>
  )
}

function Total({ name, value }: { name: string; value: string }) {
  return (
    <div>
      <dt className="type-body">{name}</dt>
      <dd className="type-number-md mt-[var(--space-2)]">{value}</dd>
    </div>
  )
}

function Row({ row, currency }: { row: LiveRow; currency: string | null }) {
  const { total } = row
  const rate = total ? clickRate(total) : null
  const numbers = total
    ? [
        ['Sent', count(total.sent)],
        ['Clicked', percent(rate) ?? 'None yet'],
        ['Sales', money(Math.round(total.sales), currency)]
      ]
    : []
  return (
    <li className={cn(styles.liveRow, 'bg-[var(--lime-soft)]')}>
      <div className={styles.liveName}>
        <h2 className="type-body-strong break-words">{row.name}</h2>
        <p className="type-caption mt-0.5 text-[var(--forest)]">{row.place}</p>
      </div>
      <FlowStatus status={row.status} />
      {numbers.length ? (
        <dl className={styles.liveNumbers}>
          {numbers.map(([name, value]) => (
            <div key={name} className="flex flex-col-reverse">
              <dt className="type-caption text-[var(--forest)]">{name}</dt>
              <dd className="type-heading">{value}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      <ButtonLink
        href={flowHref(row.id)}
        label="See flow"
        spokenLabel={`See flow ${row.name}`}
        kind="outline"
        size="row"
      />
    </li>
  )
}
