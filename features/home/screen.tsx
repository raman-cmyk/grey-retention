import type { Route } from 'next'
import { ButtonLink } from '@/components/gros/button'
import { Card } from '@/components/gros/card'
import { NavigationLink as Link } from '@/components/gros/navigation-link'
import type { HomeDashboardView } from './dashboard-model'
import { RefreshHome } from './refresh'

const number = (value: number, currency: string | null = null) =>
  new Intl.NumberFormat(
    'en-US',
    currency
      ? { style: 'currency', currency, maximumFractionDigits: 0 }
      : { maximumFractionDigits: 0 }
  ).format(value)

/** HOME-ROOM: what the emails of the last 30 days did. */
export function HomeResults({ view }: { view: HomeDashboardView }) {
  const p = view.performance
  return (
    <Card label="Last 30 days">
      <div className="flex items-baseline justify-between gap-[var(--space-6)]">
        <h2 className="type-heading">Last 30 days</h2>
        <Link
          href={'/plan' as Route}
          className="type-body-strong text-[var(--forest)] underline"
        >
          All campaigns
        </Link>
      </div>
      {p === null ? (
        <div role="status" className="type-body mt-[var(--space-6)]">
          <p>Your results did not load.</p>
          <RefreshHome />
        </div>
      ) : !p.campaigns ? (
        <p className="type-body mt-[var(--space-6)] text-[var(--stone)]">
          No campaign went out in the last 30 days.
        </p>
      ) : (
        <>
          <dl className="mt-[var(--space-6)] grid grid-cols-2 gap-[var(--space-6)] sm:grid-cols-4">
            {[
              ['Sales', p.revenue, p.currency],
              ['Orders', p.orders],
              ['Emails sent', p.recipients],
              ['Opened', p.openRate]
            ].map(([label, value, currency]) => (
              <div key={label as string}>
                <dt className="type-body text-[var(--stone)]">{label}</dt>
                <dd className="mt-1 text-[28px] leading-tight font-medium tracking-[-0.02em]">
                  {value == null
                    ? '—'
                    : label === 'Opened'
                      ? `${Math.round(Number(value) * 100)}%`
                      : number(Number(value), (currency as string) ?? null)}
                </dd>
              </div>
            ))}
          </dl>
          <ul
            aria-label="Last campaigns"
            className="mt-[var(--space-6)] flex flex-col gap-[var(--space-4)]"
          >
            {p.recent.map((c) => (
              <li
                key={c.id}
                className="type-body flex items-baseline justify-between gap-[var(--space-6)]"
              >
                <span className="min-w-0">
                  <Link
                    href={c.href as Route}
                    className="font-semibold break-words hover:underline"
                  >
                    {c.title}
                  </Link>{' '}
                  <span className="whitespace-nowrap text-[var(--stone)]">
                    {new Date(`${c.date}T12:00:00Z`).toLocaleDateString(
                      'en-US',
                      { month: 'short', day: 'numeric', timeZone: 'UTC' }
                    )}
                  </span>
                </span>
                <span className="shrink-0">
                  {c.revenue === null
                    ? 'No result yet'
                    : number(c.revenue, p.currency)}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </Card>
  )
}

/** Only while Autopilot is off: one line, never a banner. */
export function AutopilotOffer() {
  return (
    <Card size="small" label="Autopilot">
      <div className="flex flex-wrap items-center justify-between gap-[var(--space-4)]">
        <p className="type-body-strong">
          GROS can plan, make and send your campaigns by itself.
        </p>
        <ButtonLink
          href={'/plan' as Route}
          label="See Autopilot"
          size="row"
          kind="outline"
        />
      </div>
    </Card>
  )
}
