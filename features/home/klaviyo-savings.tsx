import { Wallet } from 'lucide-react'
import { ButtonLink } from '@/components/gros/button'
import {
  listCleanupHref,
  largestSuppressionCandidate
} from '@/features/audiences/cleanup'
import { count } from '@/features/audiences/insights'
import type { AudiencesView } from '@/features/audiences/read-model'
import { SavingsCalculator } from './savings-calculator'

export function KlaviyoSavings({
  view,
  owner
}: {
  view: AudiencesView
  owner: boolean
}) {
  const sample = view.state === 'ready' && view.sample
  const needsConnection =
    view.state === 'not_connected' || view.state === 'reconnect'
  if (needsConnection && !owner) return null

  const candidate =
    view.state === 'ready' &&
    !view.sample &&
    !view.stale &&
    !('empty' in view.insights)
      ? largestSuppressionCandidate(view.insights.suppressIdeas ?? [])
      : null

  return (
    <section
      aria-labelledby="klaviyo-savings-heading"
      className="flex flex-wrap items-center justify-between gap-x-8 gap-y-4 rounded-[20px] bg-[var(--white)] px-6 py-5 sm:px-8"
    >
      <div className="flex w-full min-w-0 items-start gap-4 sm:w-auto sm:flex-1">
        <span className="inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-[var(--lime)] text-[var(--forest)]">
          <Wallet size={21} aria-hidden />
        </span>
        <div className="min-w-0">
          <h2
            id="klaviyo-savings-heading"
            className="text-lg font-semibold text-[var(--ink)]"
          >
            Lower your Klaviyo bill
          </h2>
          {candidate ? (
            <p className="mt-1 text-sm break-words text-[var(--stone)]">
              <strong className="font-semibold text-[var(--forest)]">
                {count(candidate.people)}{' '}
                {candidate.people === 1 ? 'profile' : 'profiles'} to review
              </strong>{' '}
              in {candidate.name}. A lower active profile count may qualify you
              for a cheaper plan.
            </p>
          ) : (
            <p className="mt-1 text-sm text-[var(--stone)]">
              {needsConnection
                ? 'Connect live Klaviyo to find profiles that may be costing you money.'
                : sample
                  ? 'Preview list cleanup with sample data.'
                  : view.state === 'reading'
                    ? 'GROS is checking your audience for cleanup opportunities.'
                    : 'Review inactive profiles that may count toward your email plan.'}
            </p>
          )}
        </div>
      </div>
      <ButtonLink
        kind="main"
        size="row"
        href={needsConnection ? '/settings#klaviyo' : listCleanupHref}
        label={
          view.state === 'reconnect'
            ? 'Reconnect Klaviyo'
            : needsConnection
              ? 'Connect Klaviyo'
              : sample
                ? 'Preview list cleanup'
                : 'Review list cleanup'
        }
      />
      {owner ? (
        <SavingsCalculator live={view.state === 'ready' && !view.sample} />
      ) : null}
    </section>
  )
}
