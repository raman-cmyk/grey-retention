import type { ReactNode } from 'react'
import { ArrowRight, BarChart3 } from 'lucide-react'
import { AppPage, defaultAssistant } from '@/components/gros/nav'
import { NavigationLink as Link } from '@/components/gros/navigation-link'
import { HomePromptProvider } from './prompt-context'
import { BrandSetup } from './brand-setup'
import type { HomeDashboardView } from './dashboard-model'

export function HomeScreen({
  view,
  assistant = defaultAssistant,
  chat
}: {
  view: HomeDashboardView
  chat?: ReactNode
  assistant?: string
}) {
  return (
    <HomePromptProvider>
      <AppPage current="home" title="Home" assistant={assistant}>
        {chat}
        <HomeOverview view={view} />
      </AppPage>
    </HomePromptProvider>
  )
}

export function HomeOverview({ view }: { view: HomeDashboardView }) {
  return (
    <>
      <BrandSetup owner={view.owner} brands={view.brands} />
      <PerformanceBreakdown view={view} />
    </>
  )
}

function money(value: number, currency: string | null) {
  return new Intl.NumberFormat(
    'en-US',
    currency
      ? { style: 'currency', currency, maximumFractionDigits: 0 }
      : { maximumFractionDigits: 0 }
  ).format(value)
}
const count = (value: number | null | undefined) =>
  value == null ? '—' : new Intl.NumberFormat('en-US').format(value)

function PerformanceBreakdown({ view }: { view: HomeDashboardView }) {
  const p = view.performance
  return (
    <section
      aria-label="Campaign results"
      className="rounded-[20px] bg-white p-7 sm:p-10"
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-2xl font-semibold tracking-[-0.02em]">
            Your campaigns, in numbers
          </h2>
          <p className="mt-2 text-sm text-[var(--stone)]">
            Last 30 days · GROS emails · Results from Klaviyo
          </p>
        </div>
        <Link
          href="/results"
          className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-[var(--forest)]"
        >
          All results <ArrowRight size={16} aria-hidden />
        </Link>
      </div>
      {p === null ? (
        <p
          role="status"
          className="mt-7 rounded-xl bg-[var(--mist)] p-5 text-sm leading-6 text-[var(--stone)]"
        >
          Campaign results couldn’t be loaded. Open Results to check the
          connection or try again.
        </p>
      ) : (
        <>
          <dl className="mt-8 grid grid-cols-2 gap-x-6 gap-y-7 border-b border-[var(--line)] pb-8 lg:grid-cols-4">
            {[
              [
                'Attributed revenue',
                p.revenue === null ? '—' : money(p.revenue, view.currency),
                p.revenue !== null && !view.currency
                  ? 'Currency unavailable'
                  : `${p.revenueCampaigns} of ${p.campaigns} campaigns reported`
              ],
              [
                'Recipients',
                count(p.recipients),
                `${p.measured} campaigns with results`
              ],
              ['Unique clicks', count(p.clicks), 'Summed across campaigns'],
              [
                'Orders',
                count(p.orders),
                `${p.orderCampaigns} of ${p.campaigns} campaigns reported`
              ]
            ].map(([label, value, detail]) => (
              <div key={label}>
                <dt className="text-sm text-[var(--stone)]">{label}</dt>
                <dd className="mt-2 text-[clamp(30px,3vw,42px)] leading-tight font-medium tracking-[-0.03em]">
                  {value}
                </dd>
                <dd className="mt-2 text-xs text-[var(--stone)]">{detail}</dd>
              </div>
            ))}
          </dl>
          {p.campaigns ? (
            <div className="mt-6">
              <div className="mb-2 flex items-center justify-between gap-4 text-sm">
                <h3 className="font-semibold">Recent campaigns</h3>
                <span className="text-xs text-[var(--stone)]">Revenue</span>
              </div>
              <ul className="divide-y divide-[var(--line)]">
                {p.recent.map((email) => (
                  <li
                    key={email.id}
                    className="flex items-center justify-between gap-5 py-4"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium">
                        {email.subject}
                      </p>
                      <p className="mt-1 text-xs text-[var(--stone)]">
                        {new Intl.DateTimeFormat('en-US', {
                          month: 'short',
                          day: 'numeric',
                          timeZone: view.timezone
                        }).format(new Date(email.sentAt))}{' '}
                        ·{' '}
                        {email.clicks === null
                          ? 'Clicks pending'
                          : `${count(email.clicks)} clicks`}
                      </p>
                    </div>
                    <span className="shrink-0 text-base font-semibold">
                      {email.revenue === null
                        ? 'Pending'
                        : money(email.revenue, view.currency)}
                    </span>
                  </li>
                ))}
              </ul>
              {!p.complete ? (
                <p className="mt-3 text-xs leading-5 text-[var(--stone)]">
                  Some campaign results are still incomplete. Totals include
                  only reported values.
                </p>
              ) : null}
            </div>
          ) : (
            <div className="flex items-start gap-4 pt-7">
              <BarChart3
                size={23}
                className="mt-1 shrink-0 text-[var(--forest)]"
                aria-hidden
              />
              <div>
                <h3 className="text-base font-semibold">
                  Your next send starts the story.
                </h3>
                <p className="mt-1 max-w-[620px] text-sm leading-6 text-[var(--stone)]">
                  Once an email created in GROS is sent through Klaviyo, its
                  revenue, clicks and orders will appear here.
                </p>
              </div>
            </div>
          )}
          {view.capped ? (
            <p className="mt-4 text-xs leading-5 text-[var(--stone)]">
              Based on the latest 200 stored campaigns. Older sends may be
              missing from this 30-day breakdown.
            </p>
          ) : null}
        </>
      )}
    </section>
  )
}
