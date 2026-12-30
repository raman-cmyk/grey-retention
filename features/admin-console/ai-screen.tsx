import type { Route } from 'next'
import { ActionButton } from '@/components/gros/action'
import { ButtonLink } from '@/components/gros/button'
import { Card, Tile } from '@/components/gros/card'
import { Field } from '@/components/gros/input'
import { NavigationLink as Link } from '@/components/gros/navigation-link'
import { setAiDailyCap } from './actions'
import type { AiUsage, KlaviyoHealth } from './data'
import type { LiveSwitch } from '@/features/operations/live-switches'
import { AdminTable, ClosedForm, NotOpened, Two, day, moment } from './ui'

export { dollars } from './money'
import { dollars } from './money'
import { CostAmount } from './cost-amount'

const featureWords: Record<string, string> = {
  copy: 'Writing',
  design: 'Designing emails',
  assets: 'Pictures',
  playbook: 'Planning and design',
  calendar: 'Planning',
  gros: 'Ask GROS chat',
  learning: 'Learning from results'
}
const feature = (f: string) =>
  f.startsWith('platform: ')
    ? `GROS itself: ${featureWords[f.slice(10)] ?? f.slice(10)}`
    : (featureWords[f] ?? f)

/**
 * Spend per day, one bar a day (one series, so no legend: the heading
 * names it). Each bar says its day and amount on hover; the bars are
 * hidden from screen readers, and "Numbers per day" under the chart has
 * every number, split into stores and GROS itself.
 */
function DailyBars({ days }: { days: AiUsage['byDay'] }) {
  const totals = days.map((d) => d.storesMicro + d.platformMicro)
  const max = Math.max(...totals, 0)
  if (!totals.some(Boolean))
    return (
      <p className="type-body text-[var(--stone)]">
        No metered budget activity in these days.
      </p>
    )
  return (
    <figure
      aria-label="Budget accounted by day"
      className="flex flex-col gap-[var(--space-2)]"
    >
      <div
        aria-hidden
        className="flex h-[160px] items-end gap-[2px] border-b border-[var(--mist)]"
      >
        {days.map((d, i) => {
          const total = totals[i] ?? 0
          const label = `${day(d.day)}: ${dollars(total)} budget accounted`
          return (
            <div
              key={d.day}
              title={label}
              className="group flex h-full min-w-[4px] flex-1 items-end"
            >
              <div
                className="w-full rounded-t-[4px] bg-[var(--forest)] group-hover:bg-[var(--ink)]"
                style={{
                  height: total ? `${Math.max((total / max) * 100, 2)}%` : '0'
                }}
              />
            </div>
          )
        })}
      </div>
      <figcaption className="type-caption flex justify-between text-[var(--stone)]">
        <span>{day(days[0]?.day)}</span>
        <span>Highest daily budget {dollars(max)}</span>
        <span>{day(days.at(-1)?.day)}</span>
      </figcaption>
      <ClosedForm label="Numbers per day">
        <AdminTable
          label="AI budget per day"
          empty="No days."
          columns={[
            { label: 'Day', width: 'minmax(0,2fr)' },
            { label: 'Stores' },
            { label: 'GROS itself' },
            { label: 'Budget accounted' }
          ]}
          rows={days.map((d, i) => ({
            key: d.day,
            cells: [
              day(d.day),
              dollars(d.storesMicro),
              dollars(d.platformMicro),
              dollars(totals[i] ?? 0)
            ]
          }))}
        />
      </ClosedForm>
    </figure>
  )
}

/** AI cost and usage (owner pick 6). */
export function AiScreen({
  usage,
  isSuper,
  days = 30
}: {
  usage: AiUsage | null
  isSuper: boolean
  days?: number
}) {
  if (!usage?.accounting)
    return <NotOpened what="AI cost" href={`/admin/ai?days=${days}` as Route} />
  const u = usage
  const totals = usage.accounting
  return (
    <>
      <Card label="AI spend">
        <div className="flex flex-col gap-[var(--space-6)]">
          <div className="flex flex-wrap items-start justify-between gap-[var(--space-4)]">
            <div className="flex flex-col gap-[var(--space-1)]">
              <h2 className="type-heading">Last {u.days} days</h2>
              <p className="type-body text-[var(--stone)]">
                Usage cost uses provider tokens and the app&apos;s rate table.
                Unconfirmed amounts are estimates; unclassified history has no
                billing evidence. Provider invoices may differ. Days are UTC.
              </p>
            </div>
            <div className="flex flex-wrap gap-[var(--space-2)]">
              {[7, 30, 90].map((n) => (
                <ButtonLink
                  key={n}
                  href={`/admin/ai?days=${n}` as Route}
                  label={`${n} days`}
                  kind={n === u.days ? 'main' : 'outline'}
                  size="row"
                />
              ))}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-[var(--space-3)] lg:grid-cols-4">
            <Tile
              label="Usage cost"
              value={
                totals.knownCalls === 0 && totals.calls > 0
                  ? 'Unknown'
                  : dollars(totals.usageMicro)
              }
            />
            <Tile label="Unconfirmed" value={dollars(totals.estimatedMicro)} />
            <Tile
              label="Unclassified history"
              value={dollars(totals.unclassifiedMicro)}
            />
            <Tile
              label="Counted against limits"
              value={dollars(totals.budgetMicro)}
            />
          </div>
          <p className="type-caption text-[var(--stone)]">
            {totals.calls} metered calls · {totals.knownCalls} with billing
            evidence · {totals.failed} recorded provider failures ·{' '}
            {totals.unclassifiedCalls} calls without billing evidence
          </p>
          <DailyBars days={u.byDay} />
        </div>
      </Card>
      <Card label="GROS's own AI cap">
        <div className="flex flex-wrap items-start justify-between gap-[var(--space-4)]">
          <div className="flex flex-col gap-[var(--space-1)]">
            <h2 className="type-heading">
              GROS&apos;s own allowance:{' '}
              {dollars(u.cap.spentTodayMicro + u.cap.reservedTodayMicro)} of{' '}
              {dollars(u.cap.capMicro)} today
            </h2>
            <p className="type-body text-[var(--stone)]">
              Work that belongs to no store (tagging competitor emails) stops
              for the day at this cap.
              {u.cap.reservedTodayMicro
                ? ` ${dollars(u.cap.reservedTodayMicro)} is reserved or awaiting a result.`
                : ''}{' '}
              Each store pays for its AI with its GROS credits.
            </p>
          </div>
          {isSuper ? (
            <ClosedForm label="Change the cap">
              <ActionButton action={setAiDailyCap} label="Save cap">
                <Field
                  label="Daily cap in US dollars"
                  name="dollars"
                  inputMode="decimal"
                  defaultValue={(u.cap.capMicro / 1_000_000).toFixed(2)}
                  required
                />
              </ActionButton>
            </ClosedForm>
          ) : null}
        </div>
      </Card>
      <Card label="Spend per store">
        <div className="flex flex-col gap-[var(--space-6)]">
          <h2 className="type-heading">Per store</h2>
          <AdminTable
            label="AI spend per store"
            empty="No stores yet."
            columns={[
              { label: 'Store', width: 'minmax(0,2fr)' },
              { label: 'Usage cost', width: 'minmax(0,2fr)' },
              { label: 'Budget accounted' },
              { label: 'Today’s budget' },
              { label: 'Metered calls' },
              { label: 'Free credits used', width: 'minmax(0,2fr)' }
            ]}
            rows={u.byStore.map((s) => ({
              key: s.storeId,
              cells: [
                <Link
                  key="s"
                  href={`/admin/clients/${s.storeId}` as Route}
                  className="type-body-strong underline underline-offset-4"
                >
                  {s.store}
                </Link>,
                <CostAmount
                  key="cost"
                  amount={{ ...s, costMicro: s.usageMicro, runs: s.calls }}
                  available
                />,
                dollars(s.spentMicro),
                dollars(s.todayMicro),
                String(s.calls),
                s.allocationMicro ? (
                  <Two
                    key="p"
                    main={`${dollars(s.usedMicro ?? 0)} of ${dollars(s.allocationMicro)} (${Math.round(((s.usedMicro ?? 0) / s.allocationMicro) * 100)}%)`}
                    sub={`${s.plan ?? 'Plan'} · renews ${day(s.cycleEnds)}`}
                  />
                ) : (
                  <span key="p" className="text-[var(--stone)]">
                    No plan cycle yet
                  </span>
                )
              ]
            }))}
          />
        </div>
      </Card>
      <div className="grid gap-[var(--space-5)] xl:grid-cols-2">
        <Card label="Spend per job">
          <div className="flex flex-col gap-[var(--space-6)]">
            <h2 className="type-heading">Per feature</h2>
            <AdminTable
              label="AI spend per job"
              empty="No metered calls in this window."
              columns={[
                { label: 'Job', width: 'minmax(0,2fr)' },
                { label: 'Usage cost', width: 'minmax(0,2fr)' },
                { label: 'Metered calls' }
              ]}
              rows={u.byFeature.map((f) => ({
                key: f.feature,
                cells: [
                  feature(f.feature),
                  <CostAmount
                    key="cost"
                    amount={{ ...f, runs: f.calls }}
                    available
                  />,
                  String(f.calls)
                ]
              }))}
            />
          </div>
        </Card>
        <Card label="Spend per model">
          <div className="flex flex-col gap-[var(--space-6)]">
            <h2 className="type-heading">Per model</h2>
            <AdminTable
              label="AI spend per model"
              empty="No metered calls in this window."
              columns={[
                { label: 'Model', width: 'minmax(0,2fr)' },
                { label: 'Usage cost', width: 'minmax(0,2fr)' },
                { label: 'Metered calls' },
                { label: 'Provider failures' }
              ]}
              rows={u.byModel.map((m) => ({
                key: `${m.provider}/${m.model}`,
                cells: [
                  <Two key="m" main={m.model} sub={m.provider} />,
                  <CostAmount key="cost" amount={m} available />,
                  String(m.runs),
                  String(m.failed)
                ]
              }))}
            />
          </div>
        </Card>
      </div>
      <Card label="Spend per agent">
        <div className="flex flex-col gap-[var(--space-6)]">
          <h2 className="type-heading">Per agent</h2>
          <AdminTable
            label="AI spend per agent"
            empty="No metered calls in this window."
            columns={[
              { label: 'Agent', width: 'minmax(0,2fr)' },
              { label: 'Usage cost', width: 'minmax(0,2fr)' },
              { label: 'Metered calls' },
              { label: 'Provider failures' }
            ]}
            rows={u.byAgent.map((a) => ({
              key: a.agent,
              cells: [
                a.agent,
                <CostAmount key="cost" amount={a} available />,
                String(a.runs),
                String(a.failed)
              ]
            }))}
          />
        </div>
      </Card>
    </>
  )
}

const kindWords: Record<string, string> = {
  'brand.read_history': 'Reading Klaviyo history',
  'brand.read_catalog': 'Reading the catalog',
  'results.pull': 'Reading results',
  'commerce.sync': 'Catalog sync',
  'delivery.schedule': 'Scheduling',
  'delivery.cancel': 'Cancelling a send',
  'delivery.reschedule': 'Rescheduling'
}

/** Klaviyo health per store (owner pick 7). */
const switchWords = { on: 'On', off: 'Off', attention: 'Needs a fix' }

export function KlaviyoScreen({
  stores,
  switches
}: {
  stores: KlaviyoHealth | null
  switches: LiveSwitch[]
}) {
  if (!stores) return <NotOpened what="Klaviyo health" href="/admin/klaviyo" />
  const connected = stores.filter((s) => s.key?.status === 'active').length
  const problems = stores.filter(
    (s) =>
      s.key?.status === 'revoked' ||
      (s.key?.missingScopes.length ?? 0) > 0 ||
      s.lastFailure ||
      s.drafts.refused > 0
  ).length
  return (
    <>
      <Card label="Klaviyo for the whole platform">
        <div className="flex flex-col gap-[var(--space-6)]">
          <div className="flex flex-col gap-[var(--space-1)]">
            <h2 className="type-heading">
              {connected} of {stores.length} stores connected, {problems} need a
              look
            </h2>
            <p className="type-body text-[var(--stone)]">
              These switches are set in Vercel. They apply to every store,
              unless a switch says otherwise.
            </p>
          </div>
          <AdminTable
            label="Klaviyo switches"
            empty="No switches."
            columns={[
              { label: 'Switch', width: 'minmax(0,1fr)' },
              { label: 'State', width: 'minmax(0,3fr)' }
            ]}
            rows={switches.map((s) => ({
              key: s.label,
              cells: [
                s.label,
                <Two
                  key="w"
                  main={switchWords[s.state]}
                  sub={s.detail.replace(/^(On|Off): /, '')}
                />
              ]
            }))}
          />
        </div>
      </Card>
      <Card label="Klaviyo per store">
        <div className="flex flex-col gap-[var(--space-6)]">
          <h2 className="type-heading">Per store</h2>
          <AdminTable
            label="Klaviyo per store"
            empty="No stores yet."
            columns={[
              { label: 'Store', width: 'minmax(0,1.5fr)' },
              { label: 'Key', width: 'minmax(0,2fr)' },
              { label: 'Last history read', width: 'minmax(0,1.5fr)' },
              { label: 'Drafts in 30 days', width: 'minmax(0,1.5fr)' },
              { label: 'Last failure', width: 'minmax(0,2fr)' }
            ]}
            rows={stores.map((s) => ({
              key: s.storeId,
              cells: [
                <Link
                  key="s"
                  href={`/admin/clients/${s.storeId}` as Route}
                  className="type-body-strong underline underline-offset-4"
                >
                  {s.store}
                </Link>,
                s.key ? (
                  <Two
                    key="k"
                    main={
                      s.key.status === 'active'
                        ? s.key.missingScopes.length
                          ? 'Works, some access missing'
                          : 'Works'
                        : 'Removed'
                    }
                    sub={[
                      `Account ${s.key.account}`,
                      `checked ${day(s.key.checkedAt)}`,
                      s.key.missingScopes.length
                        ? `missing ${s.key.missingScopes.join(', ')}`
                        : null,
                      s.aiConnection
                        ? `AI connection until ${day(s.aiConnection.expiresAt)}`
                        : null
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  />
                ) : (
                  <span key="k" className="text-[var(--stone)]">
                    Not connected
                  </span>
                ),
                s.history ? (
                  <Two
                    key="h"
                    main={`${day(s.history.readAt)}${s.history.live ? '' : ' (sample data)'}`}
                    sub={
                      s.history.reason ??
                      `${s.history.sent} sends, ${s.history.flows} flows`
                    }
                  />
                ) : (
                  'Never'
                ),
                <Two
                  key="d"
                  main={`${s.drafts.drafted} made, ${s.drafts.refused} refused`}
                  sub={s.drafts.lastRefusal}
                />,
                s.lastFailure ? (
                  <Two
                    key="f"
                    main={kindWords[s.lastFailure.kind] ?? s.lastFailure.kind}
                    sub={`${moment(s.lastFailure.at)}${s.lastFailure.error ? ` · ${s.lastFailure.error}` : ''}`}
                  />
                ) : (
                  'None'
                )
              ]
            }))}
          />
        </div>
      </Card>
    </>
  )
}
