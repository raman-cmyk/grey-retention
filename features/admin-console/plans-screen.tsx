import type { Route } from 'next'
import { ActionButton } from '@/components/gros/action'
import { ButtonLink } from '@/components/gros/button'
import { Card, Tile } from '@/components/gros/card'
import { Field } from '@/components/gros/input'
import { NavigationLink as Link } from '@/components/gros/navigation-link'
import { SelectField } from '@/features/admin/fields'
import {
  adjustCredits,
  savePlan,
  setCreditRate,
  setStoreBilling,
  setStorePlan
} from './actions'
import { dollars } from './ai-screen'
import type { BillingStatus, CreditCosts, Plans } from './data'
import type { PaymentsSetup } from '@/lib/providers/payments'
import { creditsUsed, creditWords } from '@/features/credits/summary'
import { AdminTable, ClosedForm, NotOpened, Two, day } from './ui'
import { billingName } from './words'

/**
 * ADM-PLANS (owner pick 10): the plans (price, emails a month, free GROS
 * credits, trial) and each store's plan, billing status and use this cycle.
 * Plan payments are not connected: nobody is charged for a plan, and a
 * super admin sets each store's billing status by hand. Extra credits are
 * paid by card (GROS-CREDITS-001).
 */
type Plan = Plans['plans'][number]
type StorePlan = Plans['stores'][number]

/** "$49.00" from cents. */
export function price(minor: number | null) {
  if (minor === null) return 'No price'
  if (minor === 0) return 'Free'
  return new Intl.NumberFormat('en', {
    style: 'currency',
    currency: 'USD'
  }).format(minor / 100)
}

const billingOptions: { value: BillingStatus; label: string }[] = [
  { value: 'trial', label: 'Trial' },
  { value: 'paying', label: 'Paying' },
  { value: 'past_due', label: 'Past due' },
  { value: 'free', label: 'Free' },
  { value: 'cancelled', label: 'Cancelled (no new emails)' }
]

/** What these credits are in real AI cost, at the rate of today. */
const realAi = (micro: number, credits: Plans['credits']) =>
  dollars(Math.round((micro * 100) / credits.markupPercent))

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

/** The store's billing in a word, and when a trial ends. */
export function billingLine(s: StorePlan, now = new Date()) {
  if (!s.billing) return { main: 'Not set', sub: undefined }
  if (s.billing === 'trial' && s.trialEndsAt) {
    const ended = new Date(s.trialEndsAt) <= now
    return {
      main: ended ? 'Trial ended' : 'Trial',
      sub: `${ended ? 'Ended' : 'Ends'} ${day(s.trialEndsAt)}`
    }
  }
  return { main: capital(billingName(s.billing)), sub: undefined }
}

const used = (n: number, limit: number | null) =>
  limit === null ? `${n} (no limit)` : `${n} of ${limit}`

function PlanForm({ plan }: { plan?: Plan }) {
  return (
    <ActionButton
      action={savePlan}
      label={plan ? 'Save plan' : 'Create plan'}
      fields={{
        plan: plan?.id ?? '',
        revision: plan ? String(plan.revision) : ''
      }}
    >
      <Field
        label="Name"
        name="name"
        defaultValue={plan?.name}
        maxLength={80}
        required
      />
      <Field
        label="Short description (optional)"
        name="description"
        defaultValue={plan?.description ?? ''}
        maxLength={300}
      />
      <div className="grid grid-cols-2 gap-[var(--space-4)]">
        <Field
          label="Price in US dollars"
          name="price"
          inputMode="decimal"
          defaultValue={plan ? (plan.priceMinor / 100).toFixed(2) : ''}
          required
        />
        <Field
          label="Days in a cycle"
          name="cycleDays"
          inputMode="numeric"
          defaultValue={String(plan?.cycleDays ?? 30)}
          required
        />
        <Field
          label="Emails a cycle (empty: no limit)"
          name="emails"
          inputMode="numeric"
          defaultValue={plan?.emailsPerMonth?.toString() ?? ''}
        />
        <Field
          label="Trial days (0: no trial)"
          name="trialDays"
          inputMode="numeric"
          defaultValue={String(plan?.trialDays ?? 0)}
          required
        />
        <Field
          label="Free GROS credits a cycle, US dollars"
          name="budget"
          inputMode="decimal"
          defaultValue={
            plan ? (plan.allocationMicro / 1_000_000).toFixed(2) : ''
          }
          required
        />
        <Field
          label="Free credits a day at most, US dollars"
          name="daily"
          inputMode="decimal"
          defaultValue={plan ? (plan.dailyMicro / 1_000_000).toFixed(2) : ''}
          required
        />
      </div>
      {plan && !plan.isDefault ? (
        <SelectField
          label="Offered to new stores"
          name="active"
          defaultValue={plan.active ? 'yes' : 'no'}
          options={[
            { value: 'yes', label: 'Yes' },
            { value: 'no', label: 'No, retired: stores on it keep it' }
          ]}
        />
      ) : null}
    </ActionButton>
  )
}

const buyingWords: Record<PaymentsSetup['mode'], string> = {
  live: 'Stores can buy more by card on Stripe.',
  test: 'Stripe is in test mode: only a super admin who owns a store can try buying, and no money moves.',
  fake: 'Sample payments: no card is charged.',
  off: 'Buying is off until Stripe is set up.'
}

const workNames: Record<CreditCosts[number]['kind'], string> = {
  email: 'Emails',
  plan: '15-day plans',
  popup: 'Popups',
  chat: 'Chat answers',
  other: 'Background AI calls'
}
/** An average in dollars; under 10 cents to a tenth of a cent. */
const cents = (micro: number) =>
  new Intl.NumberFormat('en', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: Math.abs(micro) < 100_000 ? 3 : 2
  }).format(micro / 1_000_000)

function CreditsCard({
  plans,
  costs,
  payments
}: {
  plans: Plans
  costs: CreditCosts | null
  payments: PaymentsSetup['mode']
}) {
  const { credits } = plans
  const rate = (credits.markupPercent / 100).toFixed(2)
  return (
    <Card label="GROS credits">
      <div className="flex flex-col gap-[var(--space-6)]">
        <div className="flex flex-wrap items-start justify-between gap-[var(--space-4)]">
          <div className="flex flex-col gap-[var(--space-1)]">
            <h2 className="type-heading">GROS credits</h2>
            <p className="type-body text-[var(--stone)]">
              $1.00 of real AI uses ${rate} of a store&apos;s credits (
              {creditWords(credits.markupPercent * 10_000)}).{' '}
              {buyingWords[payments]}
            </p>
          </div>
          {plans.super ? (
            <ClosedForm label="Change the rate">
              <ActionButton
                action={setCreditRate}
                label="Save rate"
                fields={{ revision: String(credits.revision) }}
                confirm="New AI work uses this rate from now on, in every store. Save it?"
              >
                <Field
                  label="Credits for $1.00 of real AI, US dollars"
                  name="rate"
                  inputMode="decimal"
                  defaultValue={rate}
                  required
                />
              </ActionButton>
            </ClosedForm>
          ) : null}
        </div>
        <div className="grid grid-cols-2 gap-[var(--space-3)] lg:grid-cols-4">
          <Tile
            label="Bought in 30 days"
            value={dollars(credits.soldMinor * 10_000)}
          />
          <Tile
            label="Extra credits not used yet"
            value={dollars(
              plans.stores.reduce((sum, s) => sum + s.boughtMicro, 0)
            )}
          />
        </div>
        {costs ? (
          <AdminTable
            label="What work costs, last 30 days"
            columns={[
              { label: 'Last 30 days', width: 'minmax(0,1.4fr)' },
              { label: 'Credits each' },
              { label: 'Worth' },
              { label: 'Real AI cost' },
              { label: 'You keep' }
            ]}
            rows={costs
              .filter((c) => c.jobs > 0)
              .map((c) => ({
                key: c.kind,
                cells: [
                  <Two
                    key="w"
                    main={workNames[c.kind]}
                    sub={c.jobs.toLocaleString('en-US')}
                  />,
                  creditsUsed(c.creditsMicro / c.jobs),
                  cents(c.creditsMicro / c.jobs),
                  cents(c.costMicro / c.jobs),
                  cents((c.creditsMicro - c.costMicro) / c.jobs)
                ]
              }))}
            empty="No AI work in the last 30 days."
          />
        ) : null}
      </div>
    </Card>
  )
}

/** The plans, and every store's plan and use this cycle. */
export function PlansScreen({
  plans,
  costs = null,
  editing,
  payments,
  now = new Date()
}: {
  plans: Plans | null
  /** What work costs GROS beside its credits; null when unread. */
  costs?: CreditCosts | null
  payments: PaymentsSetup['mode']
  /** The plan asked for with ?edit=, its change form open. */
  editing: string | null
  now?: Date
}) {
  if (!plans) return <NotOpened what="Plans" href="/admin/plans" />
  const edit = editing ? plans.plans.find((p) => p.id === editing) : undefined
  const count = (b: BillingStatus) =>
    plans.stores.filter((s) => s.billing === b).length
  return (
    <>
      <Card label="Billing">
        <div className="flex flex-col gap-[var(--space-6)]">
          <div className="flex flex-col gap-[var(--space-1)]">
            <h2 className="type-heading">Billing</h2>
            <p className="type-body text-[var(--stone)]">
              Plan payments are not connected, so no card is charged for a plan.
              Set each store&apos;s billing status by hand on the store&apos;s
              page.
            </p>
          </div>
          <div className="grid grid-cols-2 gap-[var(--space-3)] lg:grid-cols-4">
            <Tile label="Paying stores" value={String(count('paying'))} />
            <Tile label="In a trial" value={String(count('trial'))} />
            <Tile label="Past due" value={String(count('past_due'))} />
            <Tile label="Cancelled" value={String(count('cancelled'))} />
          </div>
        </div>
      </Card>
      <CreditsCard plans={plans} costs={costs} payments={payments} />
      <Card label="Plans">
        <div className="flex flex-col gap-[var(--space-6)]">
          <div className="flex flex-wrap items-start justify-between gap-[var(--space-4)]">
            <div className="flex flex-col gap-[var(--space-1)]">
              <h2 className="type-heading">Plans</h2>
              <p className="type-body text-[var(--stone)]">
                A store on a plan can start this many emails a cycle and gets
                these free credits. A change reaches stores at their next cycle.
              </p>
            </div>
            {plans.super ? (
              <ClosedForm
                label="Create a plan"
                kind={edit ? 'outline' : 'main'}
              >
                <PlanForm />
              </ClosedForm>
            ) : null}
          </div>
          <AdminTable
            label="Plans"
            empty="No plans yet."
            columns={[
              { label: 'Plan', width: 'minmax(0,3fr)' },
              { label: 'Price', width: 'minmax(0,2fr)' },
              { label: 'Emails a cycle' },
              { label: 'Free credits', width: 'minmax(0,2fr)' },
              { label: 'Trial' },
              { label: 'Stores' },
              { label: '', width: '96px' }
            ]}
            rows={plans.plans.map((p) => ({
              key: p.id,
              cells: [
                <Two
                  key="n"
                  main={p.name}
                  sub={
                    p.isDefault
                      ? `For stores without a plan${p.description ? `. ${p.description}` : ''}`
                      : p.active
                        ? (p.description ?? undefined)
                        : 'Retired: not offered to new stores'
                  }
                />,
                <Two
                  key="p"
                  main={price(p.priceMinor)}
                  sub={`every ${p.cycleDays} days`}
                />,
                p.emailsPerMonth === null
                  ? 'No limit'
                  : String(p.emailsPerMonth),
                <Two
                  key="a"
                  main={dollars(p.allocationMicro)}
                  sub={`${realAi(p.allocationMicro, plans.credits)} of real AI, ${dollars(p.dailyMicro)} a day at most`}
                />,
                p.trialDays ? `${p.trialDays} days` : 'None',
                String(p.stores),
                plans.super ? (
                  <Link
                    key="e"
                    href={`/admin/plans?edit=${p.id}` as Route}
                    className="type-body-strong text-[var(--forest)] underline"
                    aria-label={`Change ${p.name}`}
                  >
                    Change
                  </Link>
                ) : (
                  ''
                )
              ]
            }))}
          />
          {edit && plans.super ? (
            <section
              aria-label={`Change ${edit.name}`}
              className="flex max-w-[560px] flex-col gap-[var(--space-4)]"
            >
              <div className="flex flex-wrap items-center justify-between gap-[var(--space-4)]">
                <h3 className="type-body-strong">Change {edit.name}</h3>
                <ButtonLink
                  href="/admin/plans"
                  label="Close"
                  kind="outline"
                  size="row"
                />
              </div>
              <PlanForm plan={edit} />
            </section>
          ) : null}
        </div>
      </Card>
      <Card label="Stores">
        <div className="flex flex-col gap-[var(--space-6)]">
          <div className="flex flex-col gap-[var(--space-1)]">
            <h2 className="type-heading">Stores</h2>
            <p className="type-body text-[var(--stone)]">
              Each store&apos;s plan, billing and use this cycle. Change a
              store&apos;s plan on its page.
            </p>
          </div>
          <AdminTable
            label="Store plans"
            empty="No stores yet."
            columns={[
              { label: 'Store', width: 'minmax(0,3fr)' },
              { label: 'Plan', width: 'minmax(0,2fr)' },
              { label: 'Billing', width: 'minmax(0,2fr)' },
              { label: 'Emails this cycle', width: 'minmax(0,2fr)' },
              { label: 'Free credits used', width: 'minmax(0,2fr)' },
              { label: 'Cycle ends', width: '120px' }
            ]}
            rows={plans.stores.map((s) => {
              const b = billingLine(s, now)
              return {
                key: s.storeId,
                cells: [
                  <Two
                    key="s"
                    main={
                      <Link
                        href={`/admin/clients/${s.storeId}` as Route}
                        className="type-body-strong text-[var(--forest)] underline"
                      >
                        {s.store}
                      </Link>
                    }
                    sub={s.storeStatus === 'active' ? undefined : 'Paused'}
                  />,
                  <Two
                    key="p"
                    main={s.plan ?? 'No plan'}
                    sub={s.plan ? price(s.priceMinor) : undefined}
                  />,
                  <Two key="b" main={b.main} sub={b.sub} />,
                  s.plan ? used(s.emailsUsed, s.emailsLimit) : '',
                  <Two
                    key="c"
                    main={
                      s.aiAllocationMicro !== null
                        ? `${dollars(s.aiUsedMicro ?? 0)} of ${dollars(s.aiAllocationMicro)}`
                        : 'None'
                    }
                    sub={
                      s.boughtMicro
                        ? `${dollars(s.boughtMicro)} extra left`
                        : undefined
                    }
                  />,
                  day(s.cycleEnds, '')
                ]
              }
            })}
          />
        </div>
      </Card>
    </>
  )
}

/** The store page's plan and billing: what it is on, and change it. */
export function StorePlanCard({
  plans,
  storeId,
  showUsage = true,
  now = new Date()
}: {
  plans: Plans | null
  storeId: string
  showUsage?: boolean
  now?: Date
}) {
  const s = plans?.stores.find((x) => x.storeId === storeId)
  if (!plans || !s)
    return (
      <Card label="Plan and billing">
        <div className="flex flex-col gap-[var(--space-1)]">
          <h2 className="type-heading">Plan and billing</h2>
          <p className="type-body text-[var(--stone)]">
            The plan did not open. Reload the page to try again.
          </p>
        </div>
      </Card>
    )
  const b = billingLine(s, now)
  const offered = plans.plans.filter((p) => p.active && p.id !== s.planId)
  return (
    <Card label="Plan and billing">
      <div className="flex flex-col gap-[var(--space-6)]">
        <div className="flex flex-col gap-[var(--space-1)]">
          <h2 className="type-heading">Plan and billing</h2>
          <p className="type-body text-[var(--stone)]">
            Plan payments are not connected: set the billing status by hand. A
            cancelled plan or an ended trial stops new emails and free credits.
          </p>
        </div>
        <div className="grid grid-cols-2 gap-[var(--space-3)] lg:grid-cols-4">
          <Tile
            label={s.plan ? `Plan (${price(s.priceMinor)})` : 'Plan'}
            value={s.plan ?? 'No plan'}
          />
          <Tile
            label={
              b.sub
                ? `Billing, ${b.sub[0].toLowerCase()}${b.sub.slice(1)}`
                : 'Billing'
            }
            value={b.main}
          />
          {showUsage ? (
            <>
              <Tile
                label="Emails this cycle"
                value={s.plan ? used(s.emailsUsed, s.emailsLimit) : 'None'}
              />
              <Tile
                label={`Free credits used${s.cycleEnds ? `, ends ${day(s.cycleEnds)}` : ''}`}
                value={
                  s.aiAllocationMicro !== null
                    ? `${dollars(s.aiUsedMicro ?? 0)} of ${dollars(s.aiAllocationMicro)}`
                    : 'None'
                }
              />
            </>
          ) : null}
        </div>
        {s.note ? (
          <p className="type-body text-[var(--ink)]">Note: {s.note}</p>
        ) : null}
        {plans.super ? (
          <div className="flex flex-col gap-[var(--space-4)]">
            {offered.length ? (
              <ClosedForm label="Change plan">
                <ActionButton
                  action={setStorePlan}
                  label="Start this plan now"
                  fields={{ store: s.storeId, cycle: s.cycleId ?? '' }}
                  confirm="A new cycle starts now, with fresh emails and free credits. Go on?"
                >
                  <SelectField
                    label="Plan"
                    name="plan"
                    defaultValue={offered[0]?.id}
                    options={offered.map((p) => ({
                      value: p.id,
                      label: `${p.name}: ${price(p.priceMinor)} every ${p.cycleDays} days${p.trialDays ? `, ${p.trialDays}-day trial` : ''}`
                    }))}
                  />
                  <SelectField
                    label="Billing status"
                    name="billing"
                    defaultValue={s.billing ?? 'paying'}
                    options={billingOptions}
                  />
                  <Field
                    label="Trial days (empty: the plan's own trial)"
                    name="trialDays"
                    inputMode="numeric"
                  />
                  <Field
                    label="Note (optional)"
                    name="note"
                    maxLength={300}
                    defaultValue={s.note ?? ''}
                  />
                </ActionButton>
              </ClosedForm>
            ) : (
              <p className="type-body text-[var(--stone)]">
                No other plan is offered. Create one on Plans and billing.
              </p>
            )}
            <ClosedForm label="Change billing status">
              <ActionButton
                action={setStoreBilling}
                label="Save status"
                fields={{ store: s.storeId }}
                confirm="Past due and cancelled change what the store can do: cancelled stops new emails. Save this status?"
              >
                <SelectField
                  label="New billing status"
                  name="billing"
                  defaultValue={s.billing ?? 'paying'}
                  options={billingOptions}
                />
                <Field
                  label="Trial days from today (for a trial)"
                  name="trialDays"
                  inputMode="numeric"
                />
                <Field
                  label="Note (optional)"
                  name="note"
                  maxLength={300}
                  defaultValue={s.note ?? ''}
                />
              </ActionButton>
            </ClosedForm>
          </div>
        ) : null}
      </div>
    </Card>
  )
}

/** The store page's extra credits: a super admin adds or removes some. */
export function StoreCreditsCard({
  plans,
  storeId
}: {
  plans: Plans | null
  storeId: string
}) {
  const s = plans?.stores.find((x) => x.storeId === storeId)
  // The plan card says when plans did not open.
  if (!plans || !s) return null
  return (
    <Card label="Extra credits">
      <div className="flex flex-col gap-[var(--space-6)]">
        <div className="flex flex-col gap-[var(--space-1)]">
          <h2 className="type-heading">Extra credits</h2>
          <p className="type-body text-[var(--stone)]">
            {dollars(s.boughtMicro)} left, bought or added here. They are used
            after the free ones and never end.
          </p>
        </div>
        {plans.super ? (
          <ClosedForm label="Add or remove credits">
            <ActionButton
              action={adjustCredits}
              label="Save credits"
              fields={{ store: s.storeId, entries: String(s.creditEntries) }}
            >
              <SelectField
                label="What to do"
                name="direction"
                defaultValue="add"
                options={[
                  { value: 'add', label: 'Add credits' },
                  { value: 'remove', label: 'Remove credits (after a refund)' }
                ]}
              />
              <Field
                label="Amount in US dollars"
                name="amount"
                inputMode="decimal"
                required
              />
              <Field
                label="Reason (only admins see it)"
                name="reason"
                minLength={3}
                maxLength={300}
                required
              />
            </ActionButton>
          </ClosedForm>
        ) : null}
      </div>
    </Card>
  )
}
