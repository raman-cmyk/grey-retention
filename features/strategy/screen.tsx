import type { Route } from 'next'
import { ActionAnswers, ActionButton } from '@/components/gros/action'
import { ButtonLink } from '@/components/gros/button'
import { Card } from '@/components/gros/card'
import { DayStrip, type Day } from '@/components/gros/day-strip'
import { ListRow, RowList, TextThumb } from '@/components/gros/list-row'
import { AppPage, CardRow, defaultAssistant } from '@/components/gros/nav'
import { Progress } from '@/components/gros/progress'
import { Status } from '@/components/gros/status'
import { EmptyState, ErrorState } from '@/components/gros/states'
import { CreditNote } from '@/features/credits/note'
import { createAllEmails, createEmail } from '@/features/email-build/actions'
import { progressWords } from '@/features/email-build/create-all'
import { startPlan } from './actions'
import { ModePick } from './mode-pick'
import { OfferPick } from './offer-pick'
import type { PlanEmail, PlanScreen as View } from './plan-screen'
import { KeepFresh } from './refresh'

/**
 * Plan (UI-PLAN-b): the plan read model (UI-PLAN-a) on the GROS
 * components. Plan next 15 days, the offer pick and Create email are the
 * owner's clicks (D17); staff see the same screen without them.
 */
export function PlanScreen({
  view,
  assistant = defaultAssistant
}: {
  view: View
  /** The assistant's name (the white label may rename it). */
  assistant?: string
}) {
  return (
    <AppPage current="plan" title="Plan" assistant={assistant}>
      <Body view={view} assistant={assistant} />
    </AppPage>
  )
}

const ownerOnly = (
  <p className="type-body text-[var(--stone)]">
    Only this workspace’s owner can plan.
  </p>
)
const planButton = (label: string, kind: 'main' | 'outline' = 'main') => (
  <div className="flex flex-col items-start gap-[var(--space-2)]">
    <ActionButton action={startPlan} label={label} kind={kind} />
    <CreditNote plans={1} className="type-caption text-[var(--stone)]" />
  </div>
)

function Body({ view, assistant }: { view: View; assistant: string }) {
  switch (view.kind) {
    case 'empty':
      return (
        <EmptyState
          title="No plan yet"
          action={view.canPlan ? planButton('Plan next 15 days') : ownerOnly}
        />
      )
    case 'planning':
      return (
        <Card>
          <Progress
            title="Planning your next 15 days"
            steps={view.steps.map((s) => ({ text: s.label, state: s.state }))}
          />
          <KeepFresh />
        </Card>
      )
    case 'failed':
      return (
        <ErrorState
          title="The plan was not made"
          reason={view.reason}
          action={view.canPlan ? planButton('Try again') : ownerOnly}
        />
      )
    case 'restart':
      return (
        <ErrorState
          title="These 15 days have begun"
          reason={view.reason}
          action={view.canPlan ? planButton('Plan next 15 days') : ownerOnly}
        />
      )
    case 'offers':
      return <Offers view={view} />
    case 'plan':
      return <Plan view={view} assistant={assistant} />
  }
}

function Offers({ view }: { view: Extract<View, { kind: 'offers' }> }) {
  const title = `What matters from ${view.days}`
  return (
    <CardRow>
      <Card label={title}>
        <h2 className="type-heading">{title}</h2>
        {view.sample && (
          <p className="type-caption mt-[var(--space-3)] text-[var(--stone)]">
            Made from the sample store until your own store is connected.
          </p>
        )}
        <p className="type-body mt-[var(--space-4)]">{view.summary}</p>
        <ul className="mt-[var(--space-5)] flex flex-col gap-[var(--space-4)]">
          {view.highlights.map((h) => (
            <li key={h.fact} className="flex flex-col gap-[var(--space-1)]">
              <p className="type-body-strong">{h.fact}</p>
              <p className="type-body text-[var(--stone)]">{h.why}</p>
            </li>
          ))}
        </ul>
      </Card>
      <Card label="Which offers should we run?">
        <h2 className="type-heading">Which offers should we run?</h2>
        {view.leftOut.length > 0 && (
          <ul className="mt-[var(--space-3)] flex flex-col gap-[var(--space-1)]">
            {view.leftOut.map((l) => (
              <li key={l} className="type-caption text-[var(--stone)]">
                {l}
              </li>
            ))}
          </ul>
        )}
        {view.none && (
          <p className="type-body mt-[var(--space-3)]">{view.none}</p>
        )}
        <div className="mt-[var(--space-6)]">
          {view.canPick ? (
            <OfferPick runId={view.runId} offers={view.offers} />
          ) : (
            <p className="type-body text-[var(--stone)]">
              Only this workspace’s owner chooses the offers.
            </p>
          )}
        </div>
      </Card>
    </CardRow>
  )
}

/** A day of the strip: a sample draft looks planned (BRAND.md’s four). */
const dayOf = (d: Extract<View, { kind: 'plan' }>['days'][number]): Day => ({
  state: d.state === 'sample_draft' ? 'planned' : d.state
})

function Plan({
  view,
  assistant
}: {
  view: Extract<View, { kind: 'plan' }>
  assistant: string
}) {
  const working = view.emails
    .filter((e) => e.status.kind === 'working')
    .map((e) => e.slot)
  const needsYou = view.emails.filter((e) => e.status.kind === 'needs_you')
  const counts = [
    `${view.counts.inKlaviyo} in Klaviyo`,
    ...(view.counts.sampleDrafts
      ? [
          `${view.counts.sampleDrafts} sample ${view.counts.sampleDrafts === 1 ? 'draft' : 'drafts'}`
        ]
      : []),
    `${view.counts.planned} planned`
  ].join(' · ')
  return (
    <>
      {view.goal.length > 0 && (
        // #33: the owner's revenue goal, as this plan worked back from it.
        <Card label="Revenue goal" size="small">
          <h2 className="type-heading">Revenue goal</h2>
          <ul className="mt-[var(--space-5)] flex flex-col gap-[var(--space-3)]">
            {view.goal.map((g) => (
              <li key={g.label} className="flex flex-col gap-[var(--space-1)]">
                <span className="type-label text-[var(--stone)]">
                  {g.label}
                </span>
                <span className="type-body">{g.sentence}</span>
              </li>
            ))}
          </ul>
          <p className="type-caption mt-[var(--space-3)] text-[var(--stone)]">
            {`As of when this plan was made, from the emails ${assistant} made. Change the goal in Settings.`}
          </p>
        </Card>
      )}
      <Card label="Your next 15 days">
        <div className="flex flex-wrap items-start justify-between gap-[var(--space-4)]">
          <div>
            <h2 className="type-heading">Your next 15 days</h2>
            <p
              aria-live="polite"
              className="type-caption mt-[var(--space-2)] text-[var(--stone)]"
            >
              {counts}
            </p>
          </div>
          {view.canPlan && planButton('Plan again', 'outline')}
        </div>
        <div className="mt-[var(--space-6)]">
          <DayStrip start={view.startOn} days={view.days.map(dayOf)} />
        </div>
        <ul className="mt-[var(--space-5)] flex flex-col gap-[var(--space-2)]">
          {view.sample && (
            <li className="type-caption text-[var(--stone)]">
              Planned from the sample store until your own store is connected:
              the products and offers are examples.
            </li>
          )}
          <li className="type-caption text-[var(--stone)]">
            Send times are your store’s time.
          </li>
          {view.noAi && (
            <li className="type-caption text-[var(--stone)]">
              Planned from the store’s facts and similar brands’ timing: the AI
              was not used for this plan.
            </li>
          )}
          {view.notes.map((n) => (
            <li key={n} className="type-caption text-[var(--stone)]">
              {n}
            </li>
          ))}
        </ul>
      </Card>
      <Card label="The emails">
        {view.canPlan && !view.none ? (
          // PICK-102: the click's answer stays when its button goes.
          <div className="flex flex-col gap-[var(--space-2)]">
            <ActionAnswers>
              <div className="flex flex-wrap items-start justify-between gap-[var(--space-4)]">
                <h2 className="type-heading">The emails</h2>
                {view.toCreate > 1 && (
                  <ActionButton
                    action={createAllEmails}
                    label={`Create all ${view.toCreate} emails`}
                    kind="lime"
                    fields={{ run: view.runId }}
                  />
                )}
              </div>
              {view.toCreate > 1 && (
                <p className="type-caption text-[var(--stone)]">
                  Makes every email not started yet, designed ones from scratch.
                  Each lands in Klaviyo as a draft.
                </p>
              )}
              {view.toCreate > 0 && (
                <CreditNote
                  emails={view.toCreate}
                  className="type-caption text-[var(--stone)]"
                />
              )}
            </ActionAnswers>
          </div>
        ) : (
          <h2 className="type-heading">The emails</h2>
        )}
        {(view.progress.working > 0 || view.progress.failed > 0) && (
          <BuildProgressBar progress={view.progress} />
        )}
        {view.none ? (
          <p className="type-body mt-[var(--space-3)]">{view.none}</p>
        ) : (
          <div className="mt-[var(--space-5)]">
            <RowList label="The emails">
              {view.emails.map((e) => (
                <ListRow
                  key={e.slot}
                  thumbnail={<TextThumb />}
                  title={e.title}
                  details={emailDetails(e)}
                  next={e.next}
                  end={<EmailEnd email={e} runId={view.runId} />}
                />
              ))}
            </RowList>
          </div>
        )}
        {/* Always on the page, so a build that stops is announced. */}
        <div aria-live="polite">
          {needsYou.length > 0 && (
            <ul
              aria-label="What needs you"
              className="mt-[var(--space-5)] flex flex-col gap-[var(--space-2)]"
            >
              {needsYou.map((e) => (
                <li key={e.slot} className="type-body text-[var(--signal-ink)]">
                  {`${e.day}, “${e.title}”. ${e.status.kind === 'needs_you' ? e.status.reason : ''}`}
                </li>
              ))}
            </ul>
          )}
        </div>
        {working.length > 0 && <KeepFresh key={working.join(',')} />}
      </Card>
    </>
  )
}

/**
 * PICK-102: how far the plan's emails got, while any is being made or has
 * failed: one bar that moves per email made (never faked) and the counts
 * in words. Why an email failed is on its row and under the list.
 */
function BuildProgressBar({
  progress: p
}: {
  progress: Extract<View, { kind: 'plan' }>['progress']
}) {
  const words = progressWords(p)
  return (
    <div className="mt-[var(--space-5)] flex flex-col gap-[var(--space-3)]">
      <div
        role="progressbar"
        aria-label="Emails made"
        aria-valuemin={0}
        aria-valuemax={p.total}
        aria-valuenow={p.ready}
        aria-valuetext={words}
        className="gros-bar overflow-hidden rounded-[var(--radius-pill)] bg-[var(--mist)]"
      >
        <div
          className="gros-mark h-full rounded-[var(--radius-pill)] bg-[var(--forest)]"
          style={{ width: `${p.total ? (p.ready / p.total) * 100 : 0}%` }}
        />
      </div>
      <p aria-live="polite" className="type-body-strong">
        {words}
      </p>
    </div>
  )
}

/** The row's line: its day, time, audience and offer, then what to know. */
export function emailDetails(e: PlanEmail): string[] {
  return [
    ...e.details,
    ...(e.status.kind === 'sample_draft'
      ? ['Sample draft, not in Klaviyo']
      : []),
    // PICK-99: what he did with it in Klaviyo, once the sync read it.
    ...(e.status.kind === 'in_klaviyo'
      ? (e.status.words ?? ['In Klaviyo as a draft'])
      : []),
    ...(e.status.kind === 'needs_you' ? [e.status.reason] : []),
    e.why
  ]
}

/** The row's one action, else its status (a sample draft looks planned). */
function EmailEnd({ email: e, runId }: { email: PlanEmail; runId: string }) {
  const action = e.action
  if (action?.kind === 'create')
    return (
      <ActionButton
        action={createEmail}
        label={action.label}
        size="row"
        kind={e.next ? 'main' : 'outline'}
        fields={{ run: runId, slot: String(e.slot) }}
      >
        {e.format === 'designed' ? (
          <ModePick slot={e.slot} title={e.title} />
        ) : null}
      </ActionButton>
    )
  if (action?.kind === 'open' && e.status.kind !== 'working')
    return (
      <ButtonLink
        href={`/plan/email/${action.buildId}` as Route}
        label="Open"
        kind="outline"
        size="row"
      />
    )
  const s = e.status
  if (s.kind === 'working') return <Status kind="working" word={s.word} />
  if (s.kind === 'needs_you') return <Status kind="needs_you" />
  if (s.kind === 'in_klaviyo') return <Status kind="in_klaviyo" />
  return <Status kind="planned" />
}
