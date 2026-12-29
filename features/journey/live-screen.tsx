import type { Route } from 'next'
import { ButtonLink } from '@/components/gros/button'
import { Card } from '@/components/gros/card'
import { money, percent } from '@/features/results/results-screen'
import type { FlowRange } from '@/lib/providers/klaviyo/flow-totals'
import { builtChannels, type BuiltFlow } from './built'
import { builtLine } from './built-screen'
import { flowStateHref } from './flow-screen'
import { FlowsBrowser, RangeLinks, type FoundFlow } from './flows-browser'
import { cn } from '@/lib/utils'
import styles from './journey.module.css'
import {
  clickRate,
  type ListedFlow,
  type LiveFlows,
  type LiveRow
} from './live'
import { builtHref } from './message-link'
import {
  FlowArrow,
  FlowIcon,
  flowHref,
  journeyHref,
  liveHref,
  messageWords
} from './parts'
import { recipes } from './recipes'
import { ownFlowIcon, slotIcons } from './slot-icons'

const count = (n: number) => new Intl.NumberFormat('en-US').format(n)

/** FLOW-106: the flows that are on, with what Klaviyo counted for them. */
export function LiveScreen({
  live,
  range,
  currency,
  notes,
  retry,
  built = []
}: {
  live: LiveFlows
  range: FlowRange
  /** The Klaviyo account's; null: plain amounts. */
  currency: string | null
  /** Why there are no numbers, or what is missing from the list. */
  notes: string[]
  /** Offer to ask Klaviyo again. */
  retry: boolean
  /** The flows GROS is building for the store. */
  built?: BuiltFlow[]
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
  const drafts = draftRows(live.drafts, built)
  if (!rows.length && !drafts.length)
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
      <Card label="Flow results">
        <div className="flex flex-col gap-[var(--space-7)]">
          <RangeLinks range={range} />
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
        </div>
      </Card>
      <Card>
        <FlowsBrowser
          caption={total && rows.length ? 'Sales as Klaviyo counts them' : null}
          noneLive={notes.length ? 'No live flow found' : 'No flow is live yet'}
          live={rows.map((row) => ({
            key: row.id,
            words: words(row.name, row.place),
            row: <Row row={row} currency={currency} range={range} />
          }))}
          drafts={drafts}
        />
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

function Row({
  row,
  currency,
  range
}: {
  row: LiveRow
  currency: string | null
  range: FlowRange
}) {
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
    <div className={styles.liveRow}>
      <FlowIcon icon={row.slot ? slotIcons[row.slot] : ownFlowIcon} on />
      <div>
        <h2 className="type-body-strong break-words">{row.name}</h2>
        <p className="type-caption mt-0.5 text-[var(--stone)]">{row.place}</p>
      </div>
      {numbers.length ? (
        <dl className={styles.liveNumbers}>
          {numbers.map(([name, value]) => (
            <div key={name} className="flex flex-col-reverse">
              <dt className="type-caption text-[var(--stone)]">{name}</dt>
              <dd className="type-heading">{value}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      <FlowArrow
        href={flowStateHref(row.id, {}, null, range)}
        name={row.name}
      />
    </div>
  )
}

/** What a search looks in. */
const words = (...parts: string[]) => parts.join(' ').toLowerCase()

/**
 * FLOW-FIND-001: the flows that are not on. The store's own in Klaviyo, and
 * those GROS built, also before they are in Klaviyo; each one shows once.
 */
function draftRows(drafts: ListedFlow[], built: BuiltFlow[]): FoundFlow[] {
  const saved = new Map(built.map((f) => [f.save?.klaviyoFlow, f]))
  return [
    ...built
      .filter((f) => !f.save?.klaviyoFlow)
      .map((f) => ({
        key: f.id,
        words: words(f.name, builtLine(f)),
        row: (
          <DraftRow
            slot={recipes[f.kind].slot}
            name={f.name}
            line={builtLine(f)}
            sends={messageWords(builtChannels(f))}
            href={builtHref(f.id)}
          />
        )
      })),
    ...drafts.map((flow) => {
      const mine = saved.get(flow.id)
      return {
        key: flow.id,
        words: words(flow.name, flow.place),
        row: (
          <DraftRow
            slot={flow.slot}
            name={flow.name}
            line={
              flow.status === 'manual'
                ? `${flow.place} · Set to manual in Klaviyo`
                : flow.place
            }
            // Nothing is known about a flow Klaviyo did not give in full.
            sends={flow.channels.length ? messageWords(flow.channels) : null}
            href={mine ? builtHref(mine.id) : flowHref(flow.id)}
          />
        )
      }
    })
  ]
}

function DraftRow({
  slot,
  name,
  line,
  sends,
  href
}: {
  slot: ListedFlow['slot']
  name: string
  line: string
  sends: string | null
  href: Route
}) {
  return (
    <div className={styles.liveRow}>
      <FlowIcon icon={slot ? slotIcons[slot] : ownFlowIcon} on={false} />
      <div>
        <h2 className="type-body-strong break-words">{name}</h2>
        <p className="type-caption mt-0.5 text-[var(--stone)]">{line}</p>
      </div>
      {sends ? (
        <p className={cn(styles.draftSends, 'type-caption')}>{sends}</p>
      ) : null}
      <FlowArrow href={href} name={name} />
    </div>
  )
}
