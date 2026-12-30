import type { Route } from 'next'
import { ButtonLink } from '@/components/gros/button'
import { Card } from '@/components/gros/card'
import { NavigationLink as Link } from '@/components/gros/navigation-link'
import {
  figures,
  needsAttention,
  recentStores,
  type Attention,
  type DashboardData,
  type Figure
} from './dashboard'
import type { AuditRow } from './data'
import { klaviyoWords, onboardingWords } from './store-labels'
import { AdminTable, Two, day, moment } from './ui'
import { auditWords, billingName } from './words'

const shown = 6

function FigureCard({ figure }: { figure: Figure }) {
  return (
    <Link
      href={figure.href as Route}
      className="flex min-w-0 flex-col gap-[var(--space-1)] rounded-[var(--radius-lg)] bg-[var(--white)] p-[var(--space-6)] hover:bg-[var(--lime-soft)]"
    >
      <span className="type-label text-[var(--stone)]">{figure.label}</span>
      <span className="type-number-md">{figure.value}</span>
      {figure.note ? (
        <span className="type-caption text-[var(--stone)]">{figure.note}</span>
      ) : null}
    </Link>
  )
}

function AttentionRows({
  items,
  label
}: {
  items: Attention[]
  label: string
}) {
  return (
    <ul aria-label={label} className="flex flex-col gap-[var(--space-1)]">
      {items.map((item) => (
        <li key={item.key}>
          <Link
            href={item.href as Route}
            className="-mx-[var(--space-4)] flex flex-col rounded-[var(--radius-md)] px-[var(--space-4)] py-[var(--space-3)] hover:bg-[var(--mist)]"
          >
            <span className="type-body-strong break-words">{item.title}</span>
            <span className="type-caption break-words text-[var(--stone)]">
              {item.detail}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  )
}

function AttentionCard({ items }: { items: Attention[] }) {
  const rest = items.slice(shown)
  return (
    <Card label="Needs attention">
      <div className="flex flex-col gap-[var(--space-4)]">
        <h2 className="type-heading flex min-h-[var(--control-sm)] items-center">
          {items.length ? 'Needs attention' : 'Nothing needs attention'}
        </h2>
        {items.length ? (
          <AttentionRows
            items={items.slice(0, shown)}
            label="Needs attention"
          />
        ) : null}
        {rest.length ? (
          <details className="flex flex-col">
            <summary className="type-body-strong w-fit cursor-pointer text-[var(--forest)]">
              {rest.length} more
            </summary>
            <AttentionRows items={rest} label="More that needs attention" />
          </details>
        ) : null}
      </div>
    </Card>
  )
}

function LogCard({ log }: { log: AuditRow[] | null }) {
  return (
    <Card label="Latest admin actions">
      <div className="flex flex-col gap-[var(--space-4)]">
        <div className="flex items-center justify-between gap-[var(--space-4)]">
          <h2 className="type-heading">Latest admin actions</h2>
          <ButtonLink
            href="/admin/log"
            label="Open log"
            kind="outline"
            size="row"
          />
        </div>
        {log?.length ? (
          <ul
            aria-label="Latest admin actions"
            className="flex flex-col gap-[var(--space-4)]"
          >
            {log.slice(0, shown).map((row) => (
              <li key={row.id} className="flex flex-col">
                <span className="type-body break-words">
                  {auditWords(row.action, row.target, row.detail)}
                </span>
                <span className="type-caption break-words text-[var(--stone)]">
                  {[row.actor, moment(row.at)].filter(Boolean).join(' · ')}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="type-body text-[var(--stone)]">
            {log ? 'No admin actions yet.' : 'The admin log did not open.'}
          </p>
        )}
      </div>
    </Card>
  )
}

function StoresCard({ data }: { data: DashboardData }) {
  if (!data.stores) return null
  return (
    <Card label="Stores">
      <div className="flex flex-col gap-[var(--space-5)]">
        <div className="flex items-center justify-between gap-[var(--space-4)]">
          <h2 className="type-heading">Stores</h2>
          <ButtonLink
            href="/admin/clients"
            label="All stores"
            kind="outline"
            size="row"
          />
        </div>
        <AdminTable
          label="Stores"
          empty="No stores yet."
          columns={[
            { label: 'Store', width: 'minmax(0,2fr)' },
            { label: 'Plan', width: 'minmax(0,1.2fr)' },
            { label: 'Klaviyo' },
            { label: 'Emails this cycle' },
            { label: 'Last activity' }
          ]}
          rows={recentStores(data.stores, 8).map((s) => {
            const plan = data.plans?.stores.find((p) => p.storeId === s.id)
            return {
              key: s.id,
              cells: [
                <Two
                  key="s"
                  main={
                    <Link
                      href={`/admin/clients/${s.id}` as Route}
                      className="hover:underline"
                    >
                      {s.name}
                    </Link>
                  }
                  sub={
                    s.status === 'paused'
                      ? 'Paused'
                      : (onboardingWords[s.onboarding] ?? s.onboarding)
                  }
                />,
                !data.plans ? (
                  'Unknown'
                ) : plan?.plan ? (
                  <Two
                    key="p"
                    main={plan.plan}
                    sub={plan.billing ? billingName(plan.billing) : null}
                  />
                ) : (
                  'No plan'
                ),
                klaviyoWords(s.klaviyo),
                !data.plans
                  ? 'Unknown'
                  : plan?.emailsLimit
                    ? `${plan.emailsUsed} of ${plan.emailsLimit}`
                    : String(plan?.emailsUsed ?? 0),
                day(s.lastActivity)
              ]
            }
          })}
        />
      </div>
    </Card>
  )
}

/**
 * The admin Dashboard (ADM-DASH-001): four numbers, what needs an admin,
 * the latest admin actions and the stores. Every row opens the page where
 * it is fixed; the sidebar already lists the pages, so this one does not.
 */
export function DashboardScreen({
  data,
  log,
  now
}: {
  data: DashboardData
  log: AuditRow[] | null
  now: Date
}) {
  return (
    <>
      <div className="grid grid-cols-2 gap-[var(--space-5)] xl:grid-cols-4">
        {figures(data).map((f) => (
          <FigureCard key={f.label} figure={f} />
        ))}
      </div>
      <div className="grid gap-[var(--space-5)] xl:grid-cols-2">
        <AttentionCard items={needsAttention(data, now)} />
        <LogCard log={log} />
      </div>
      <StoresCard data={data} />
    </>
  )
}
