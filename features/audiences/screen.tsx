import type { Route } from 'next'
import type { ReactNode } from 'react'
import { ButtonLink } from '@/components/gros/button'
import { Card, Tile } from '@/components/gros/card'
import { AppPage } from '@/components/gros/nav'
import { NavigationLink } from '@/components/gros/navigation-link'
import { EmptyState, ErrorState } from '@/components/gros/states'
import { HygieneCard } from './hygiene-card'
import type { HygieneView } from './hygiene-view'
import { relativeTime } from '@/lib/brand-time'
import { cn } from '@/lib/utils'
import {
  count,
  money,
  pct,
  type Bar,
  type CustomerInsights,
  type RawList,
  type RawSegment,
  type SegmentIdea
} from './insights'
import type { AudiencesProblem, AudiencesView } from './read-model'
import type { StoredInsights } from './stored'

// Klaviyo is connected on the Klaviyo card of the GROS Settings (UI-AUDc).
export const connectKlaviyoHref: Route = '/settings#klaviyo'
export const audiencesHref: Route = '/audiences'

/** A segment's own page (UI-AUDc). */
export const segmentHref = (id: string) =>
  `/audiences/segments/${encodeURIComponent(id)}` as Route
/** A list's own page (UI-AUDc). */
export const listHref = (id: string) =>
  `/audiences/lists/${encodeURIComponent(id)}` as Route

/** The page's two parts (`/audiences?tab=segments`). */
export const audienceTabs = [
  { key: 'customers', label: 'Customers' },
  { key: 'segments', label: 'Segments' }
] as const
export type AudienceTab = (typeof audienceTabs)[number]['key']

export function audienceTab(value: string | string[] | undefined): AudienceTab {
  const v = Array.isArray(value) ? value[0] : value
  return v === 'segments' ? 'segments' : 'customers'
}
const tabHref = (tab: AudienceTab) =>
  (tab === 'customers' ? '/audiences' : '/audiences?tab=segments') as Route

export const people = (n: number) =>
  n === 1 ? '1 person' : `${count(n)} people`

const monthWords = (key: string) =>
  new Date(`${key}-01T00:00:00Z`).toLocaleDateString('en-US', {
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC'
  })
const dayWords = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-US', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC'
  })

/**
 * Audiences (AUD-INSIGHTS-001): who the store's customers are, worked out
 * from its own Klaviyo orders, with segments worth trying and segments to
 * leave out. Read only: GROS creates nothing in Klaviyo from this page.
 */
export function AudiencesScreen({
  view,
  owner,
  tab = 'customers',
  now = new Date(),
  hygiene
}: {
  view: AudiencesView
  owner: boolean
  tab?: AudienceTab
  now?: Date
  /** PICK-101: who every email leaves out (missing: not shown). */
  hygiene?: HygieneView
}) {
  return (
    <AppPage current="audiences" title="Audiences">
      {view.state === 'ready' ? (
        <>
          <Tabs current={tab} />
          {tab === 'customers' ? (
            'empty' in view.insights ? (
              <NoOrders />
            ) : (
              <Customers
                insights={view.insights}
                source={sourceWords(view, now)}
              />
            )
          ) : (
            <Segments
              insights={view.insights}
              source={sourceWords(view, now)}
              hygiene={
                hygiene ? <HygieneCard view={hygiene} owner={owner} /> : null
              }
            />
          )}
        </>
      ) : view.state === 'reading' ? (
        <Section
          title="Reading your customers"
          note="From your Klaviyo account"
        >
          <p className="type-body max-w-[640px] text-[var(--stone)]">
            GROS is going through your orders, clicks and segments in Klaviyo.
            This takes about a minute the first time. Nothing is changed in
            Klaviyo.
          </p>
          <div>
            <ButtonLink href={audiencesHref} label="Refresh" />
          </div>
        </Section>
      ) : (
        <AudiencesProblemCard
          problem={view}
          owner={owner}
          retryHref={audiencesHref}
        />
      )}
    </AppPage>
  )
}

function sourceWords(
  view: Extract<AudiencesView, { state: 'ready' }>,
  now: Date
): string {
  if (view.sample)
    return 'Sample data, made up to show this page. Connect your live Klaviyo account to see your own customers'
  const read = `Read from Klaviyo ${relativeTime(view.insights.readAt, now)}`
  if (view.refreshing) return `${read}, reading again now`
  return view.stale ? `${read}. ${view.stale.replace(/\.$/, '')}` : read
}

/* ───────────── shared pieces: one grid everywhere ───────────── */

function Tabs({ current }: { current: AudienceTab }) {
  return (
    <nav
      aria-label="Audiences sections"
      className="flex flex-wrap gap-x-[var(--space-8)] gap-y-[var(--space-2)] px-[var(--space-2)]"
    >
      {audienceTabs.map((t) => (
        <NavigationLink
          key={t.key}
          href={tabHref(t.key)}
          aria-current={t.key === current ? 'page' : undefined}
          className={
            t.key === current
              ? 'type-body-strong border-b-2 border-[var(--forest)] py-[var(--space-2)] text-[var(--ink)]'
              : 'type-body border-b-2 border-transparent py-[var(--space-2)] text-[var(--stone)] hover:text-[var(--ink)]'
          }
        >
          {t.label}
        </NavigationLink>
      ))}
    </nav>
  )
}

/** A card: its title on the left, one quiet line on the right, then the body. */
function Section({
  title,
  note,
  tone,
  children
}: {
  title: string
  note?: ReactNode
  tone?: 'lime'
  children: ReactNode
}) {
  return (
    <Card label={title} tone={tone} className="h-full">
      <div className="flex flex-col gap-[var(--space-6)]">
        <div className="flex items-baseline justify-between gap-[var(--space-6)]">
          <h2 className="type-heading">{title}</h2>
          {note ? (
            <p
              className={cn(
                'type-caption max-w-[560px] text-right',
                tone === 'lime' ? 'text-[var(--forest)]' : 'text-[var(--stone)]'
              )}
            >
              {note}
            </p>
          ) : null}
        </div>
        {children}
      </div>
    </Card>
  )
}

function Pair({ children }: { children: ReactNode }) {
  return (
    <div className="grid grid-cols-1 gap-[var(--space-5)] lg:grid-cols-2">
      {children}
    </div>
  )
}

/** A thin horizontal bar: `share` of its track, 0 to 1. */
function Meter({ share, onLime = false }: { share: number; onLime?: boolean }) {
  return (
    <div
      aria-hidden
      className={cn(
        'h-[10px] w-full overflow-hidden rounded-[var(--radius-pill)]',
        onLime ? 'bg-[var(--lime-tile)]' : 'bg-[var(--mist)]'
      )}
    >
      <div
        className="h-full rounded-[var(--radius-pill)] bg-[var(--forest)]"
        style={{ width: `${Math.max(0, Math.min(1, share)) * 100}%` }}
      />
    </div>
  )
}

/** Upright bars with their number on top and label below. */
function Columns({ bars, label }: { bars: Bar[]; label: string }) {
  const top = Math.max(1, ...bars.map((b) => b.customers))
  return (
    <ul
      aria-label={label}
      className="grid gap-[var(--space-3)]"
      style={{ gridTemplateColumns: `repeat(${bars.length}, minmax(0, 1fr))` }}
    >
      {bars.map((b) => (
        <li key={b.label} className="flex flex-col gap-[var(--space-2)]">
          <div className="flex h-[168px] flex-col justify-end gap-[var(--space-2)]">
            <span className="type-label text-center">{count(b.customers)}</span>
            <div
              className="w-full rounded-[var(--radius-sm)] bg-[var(--forest)]"
              style={{ height: `${Math.max(2, (b.customers / top) * 132)}px` }}
            />
          </div>
          <span className="type-caption text-center text-[var(--stone)]">
            {b.label}
          </span>
        </li>
      ))}
    </ul>
  )
}

/* ───────────── Customers ───────────── */

function Customers({
  insights,
  source
}: {
  insights: CustomerInsights
  source: string
}) {
  const h = insights.headline
  const cur = insights.currency
  const w = insights.window
  const covered = `${count(w.orders)} orders since ${dayWords(w.from)}${w.complete ? '' : ' (the newest GROS could read)'}`
  return (
    <>
      <Section title="Your customers" note={`${source}. ${covered}.`}>
        <div className="grid grid-cols-5 gap-[var(--space-4)]">
          <Tile label="Customers" value={count(h.customers)} />
          <Tile label="Lifetime value" value={money(h.ltv, cur)} />
          <Tile label="Repeat rate" value={pct(h.repeatRate)} />
          <Tile label="Average order" value={money(h.aov, cur)} />
          <Tile
            label="Time to 2nd order"
            value={
              h.daysToSecond === null ? 'Too early' : `${h.daysToSecond} days`
            }
          />
        </div>
        <p className="type-body text-[var(--stone)]">
          Lifetime value is what a customer spent with you on average since{' '}
          {dayWords(w.from)}. Repeat customers bring in{' '}
          {pct(h.repeatRevenueShare)} of your revenue; each customer places{' '}
          {h.ordersPerCustomer.toFixed(1)} orders on average.
          {insights.discounts
            ? ` ${pct(insights.discounts.firstOrderShare)} of first orders use a discount code.`
            : ''}
        </p>
      </Section>
      <Pair>
        <Ladder insights={insights} />
        <Section
          title="When they come back"
          note={
            h.daysToSecond === null
              ? 'Days from the first to the second order'
              : `Half come back within ${h.daysToSecond} days`
          }
        >
          <Columns
            bars={insights.secondOrderTiming}
            label="Customers by days to their second order"
          />
        </Section>
      </Pair>
      <Groups insights={insights} />
      <Cohorts insights={insights} />
      <Pair>
        <FirstProducts insights={insights} />
        <Section
          title="Orders per customer"
          note="Customers by how many orders they placed"
        >
          <Columns
            bars={insights.orderCounts}
            label="Customers by number of orders"
          />
        </Section>
      </Pair>
    </>
  )
}

function Ladder({ insights }: { insights: CustomerInsights }) {
  const [one, two, three] = insights.ladder
  const steps: [string, number | null][] = [
    ['1st to 2nd order', one ?? null],
    ['2nd to 3rd order', two ?? null],
    ['3rd to 4th order', three ?? null]
  ]
  const hard = one !== null && two !== null && two > one * 1.3
  return (
    <Section
      tone="lime"
      title={
        hard ? 'The second order is the hard part' : 'How customers step up'
      }
      note="Customers who order once more"
    >
      <dl className="grid grid-cols-[150px_minmax(0,1fr)_64px] items-center gap-x-[var(--space-5)] gap-y-[var(--space-5)]">
        {steps.map(([label, share]) => (
          <div key={label} className="contents">
            <dt className="type-label">{label}</dt>
            <dd>
              <Meter share={share ?? 0} onLime />
            </dd>
            <dd className="type-number-md text-right">
              {share === null ? '—' : pct(share)}
            </dd>
          </div>
        ))}
      </dl>
      <p className="type-body">
        {hard
          ? `Only ${pct(one!)} of customers come back for a second order, but ${pct(two!)} of those who do order a third time. Every second order you win is worth more than it looks.`
          : 'Each step shows how many customers who reached one order went on to the next.'}
      </p>
    </Section>
  )
}

function Groups({ insights }: { insights: CustomerInsights }) {
  const cur = insights.currency
  const top = Math.max(0.01, ...insights.groups.map((g) => g.share))
  return (
    <Section
      title="Customer groups"
      note="Every customer sits in one group, by how often and how lately they ordered"
    >
      <div className="grid grid-cols-[200px_minmax(0,1fr)_120px_140px_140px] items-center gap-x-[var(--space-6)] gap-y-[var(--space-5)]">
        <span />
        <span className="type-caption text-[var(--stone)]">
          Share of customers
        </span>
        <span className="type-caption text-right text-[var(--stone)]">
          Customers
        </span>
        <span className="type-caption text-right text-[var(--stone)]">
          Share of revenue
        </span>
        <span className="type-caption text-right text-[var(--stone)]">
          Spent each
        </span>
        {insights.groups.map((g) => (
          <div key={g.key} className="contents">
            <div className="flex flex-col gap-[2px]">
              <span className="type-body-strong">{g.name}</span>
              <span className="type-caption text-[var(--stone)]">{g.rule}</span>
            </div>
            <div className="flex items-center gap-[var(--space-3)]">
              <Meter share={g.share / top} />
              <span className="type-label w-[44px] shrink-0 text-right">
                {pct(g.share)}
              </span>
            </div>
            <span className="type-body text-right">{count(g.customers)}</span>
            <span className="type-body text-right">{pct(g.revenueShare)}</span>
            <span className="type-body text-right">
              {money(g.avgSpend, cur)}
            </span>
          </div>
        ))}
      </div>
    </Section>
  )
}

/** Lime shades by how good a cell is, against the table's best cell. */
function shade(value: number, best: number) {
  if (value <= 0) return 'bg-[var(--mist)]'
  const r = value / best
  return r < 0.25
    ? 'bg-[var(--lime-soft)]'
    : r < 0.5
      ? 'bg-[var(--lime-tile)]'
      : r < 0.75
        ? 'bg-[var(--lime)]'
        : 'bg-[var(--lime-deep)]'
}

function Cohorts({ insights }: { insights: CustomerInsights }) {
  if (!insights.cohorts.length) return null
  const best = Math.max(
    0.01,
    ...insights.cohorts.flatMap((c) => c.back.map((v) => v ?? 0))
  )
  const days = [30, 60, 90, 120, 150, 180]
  return (
    <Section
      title="Back for a second order, by month of first order"
      note="Share of each month's new customers who ordered again within 30 to 180 days"
    >
      <table className="w-full border-separate border-spacing-[6px]">
        <thead>
          <tr>
            <th className="type-caption w-[188px] text-left font-normal text-[var(--stone)]">
              First order
            </th>
            <th className="type-caption w-[120px] text-right font-normal text-[var(--stone)]">
              New customers
            </th>
            {days.map((d) => (
              <th
                key={d}
                className="type-caption text-center font-normal text-[var(--stone)]"
              >
                {d} days
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {insights.cohorts.map((c) => (
            <tr key={c.month}>
              <th scope="row" className="type-body text-left font-normal">
                {monthWords(c.month)}
              </th>
              <td className="type-body text-right">{count(c.customers)}</td>
              {c.back.map((v, i) => (
                <td
                  key={days[i]}
                  className={cn(
                    'type-label h-[40px] rounded-[var(--radius-sm)] text-center',
                    v === null ? '' : shade(v, best)
                  )}
                >
                  {v === null ? '' : pct(v)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </Section>
  )
}

function FirstProducts({ insights }: { insights: CustomerInsights }) {
  const overall = insights.headline.repeatRate
  return (
    <Section
      title="First product, and who comes back"
      note={`Repeat rate by first product; ${pct(overall)} across the store`}
    >
      {insights.firstProducts.length === 0 ? (
        <p className="type-body text-[var(--stone)]">
          Not enough first orders with product names yet.
        </p>
      ) : (
        <div className="grid grid-cols-[minmax(0,1fr)_160px_48px] items-center gap-x-[var(--space-5)] gap-y-[var(--space-4)]">
          {insights.firstProducts.map((p) => (
            <div key={p.name} className="contents">
              <div className="flex min-w-0 flex-col gap-[2px]">
                <span className="type-body-strong truncate" title={p.name}>
                  {p.name}
                </span>
                <span className="type-caption text-[var(--stone)]">
                  {people(p.customers)} started here
                </span>
              </div>
              <Meter share={p.repeatRate} />
              <span className="type-label text-right">{pct(p.repeatRate)}</span>
            </div>
          ))}
        </div>
      )}
    </Section>
  )
}

function NoOrders() {
  return (
    <Section title="No orders in Klaviyo yet" note="Customers">
      <p className="type-body max-w-[640px] text-[var(--stone)]">
        GROS found no Placed Order events in your Klaviyo account for the last
        two years. Once your store sends orders to Klaviyo, your customers,
        their lifetime value and segment ideas show here. Your Klaviyo segments
        and lists are under Segments.
      </p>
    </Section>
  )
}

/* ───────────── Segments ───────────── */

function Segments({
  insights,
  source,
  hygiene
}: {
  insights: StoredInsights
  source: string
  /** PICK-101: the "Left out" card, after the segments to leave out. */
  hygiene?: ReactNode
}) {
  const full = 'empty' in insights ? null : insights
  return (
    <>
      {full ? (
        <>
          <Ideas
            title="Segments worth trying"
            note={`${source}. GROS has not created these in Klaviyo: each says who is in it, so you can build it there.`}
            ideas={full.tryIdeas}
            empty="No new segment ideas from your orders yet."
            size={() => null}
          />
          <Ideas
            title="Segments to leave out"
            note="Leaving these people out of campaigns saves sends and keeps your emails out of spam"
            ideas={full.suppressIdeas}
            empty="Nobody to leave out right now."
            size={(n) => `${count(n)} fewer emails each campaign`}
          />
        </>
      ) : null}
      {hygiene}
      <Pair>
        <Existing
          title="Your Klaviyo segments"
          rows={insights.segments}
          empty="No segments in Klaviyo yet."
        />
        <Existing
          title="Your Klaviyo lists"
          rows={insights.lists}
          empty="No lists in Klaviyo yet."
        />
      </Pair>
    </>
  )
}

function Ideas({
  title,
  note,
  ideas,
  empty,
  size
}: {
  title: string
  note: string
  ideas: SegmentIdea[]
  empty: string
  /** A second line under the size, or null. */
  size: (n: number) => string | null
}) {
  return (
    <Section title={title} note={note}>
      {ideas.length === 0 ? (
        <p className="type-body text-[var(--stone)]">{empty}</p>
      ) : (
        <ul className="flex flex-col gap-[var(--space-8)]">
          {ideas.map((idea) => (
            <li
              key={idea.key}
              className="grid grid-cols-[minmax(0,1fr)_300px] gap-x-[var(--space-10)]"
            >
              <div className="flex flex-col gap-[var(--space-2)]">
                <h3 className="type-body-strong">{idea.name}</h3>
                <p className="type-body text-[var(--ink-soft)]">{idea.why}</p>
                <p className="type-caption text-[var(--stone)]">
                  Who: {idea.rule}
                </p>
              </div>
              <div className="flex flex-col gap-[var(--space-1)] text-right">
                <span className="type-number-md">{people(idea.people)}</span>
                {size(idea.people) ? (
                  <span className="type-caption text-[var(--stone)]">
                    {size(idea.people)}
                  </span>
                ) : null}
                {idea.value ? (
                  <span className="type-caption text-[var(--stone)]">
                    {idea.value.words}
                  </span>
                ) : null}
                <span className="type-caption text-[var(--stone)]">
                  {idea.key.startsWith('segment_')
                    ? 'Already a segment in your Klaviyo'
                    : idea.existing
                      ? `Maybe already in Klaviyo: “${idea.existing}”`
                      : 'Not among your Klaviyo segments'}
                </span>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Section>
  )
}

function Existing({
  title,
  rows,
  empty
}: {
  title: string
  rows: (RawSegment | RawList)[] | null
  empty: string
}) {
  return (
    <Section title={title}>
      {!rows ? (
        <p className="type-body text-[var(--stone)]">
          Could not be read just now.
        </p>
      ) : rows.length === 0 ? (
        <p className="type-body text-[var(--stone)]">{empty}</p>
      ) : (
        <ul className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-[var(--space-6)] gap-y-[var(--space-4)]">
          {rows.map((r) => (
            <li key={r.id} className="contents">
              <span className="type-body min-w-0 break-words">
                {r.name}
                {'starred' in r && r.starred ? (
                  <span className="type-caption text-[var(--stone)]">
                    {' '}
                    · Starred
                  </span>
                ) : null}
              </span>
              <span className="type-body text-right text-[var(--stone)]">
                {r.people === null ? 'Size not given' : people(r.people)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Section>
  )
}

/**
 * Why Klaviyo's audiences cannot be shown, with the one button that fixes
 * it, on Audiences and on a segment's or a list's page alike: the owner
 * connects or reconnects Klaviyo on Settings; staff are told who does.
 */
export function AudiencesProblemCard({
  problem,
  owner,
  retryHref
}: {
  problem: AudiencesProblem
  owner: boolean
  /** The page Try again opens again. */
  retryHref: Route
}) {
  if (problem.state === 'not_connected')
    return owner ? (
      <EmptyState
        title="Klaviyo not connected"
        action={
          <ButtonLink href={connectKlaviyoHref} label="Connect Klaviyo" />
        }
      />
    ) : (
      <Card label="Klaviyo">
        <h2 className="type-heading">Klaviyo not connected</h2>
        <p className="type-body mt-[var(--space-3)] text-[var(--stone)]">
          The store’s owner connects Klaviyo. Its segments and lists then show
          here.
        </p>
      </Card>
    )
  if (problem.state === 'reconnect')
    return (
      <ErrorState
        title="Klaviyo key stopped working"
        reason={
          owner
            ? 'Reconnect Klaviyo with a new private key to see your segments and lists.'
            : 'The store’s owner reconnects Klaviyo with a new private key.'
        }
        action={
          owner ? (
            <ButtonLink href={connectKlaviyoHref} label="Reconnect" />
          ) : null
        }
      />
    )
  return (
    <ErrorState
      title="Audiences could not be read"
      reason={
        problem.retry
          ? `${problem.reason} Try again in a minute.`
          : problem.reason
      }
      action={
        problem.retry ? <ButtonLink href={retryHref} label="Try again" /> : null
      }
    />
  )
}
