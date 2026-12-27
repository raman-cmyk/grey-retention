import { ButtonLink } from '@/components/gros/button'
import { grosRoot } from '@/components/gros/font'
import type { Buying } from './buying'
import { creditStopReason, moreCredits, type CreditSummary } from './summary'

/**
 * GROS-CREDITS-001: over every GROS screen while the store is out of
 * credits, for the owner and managers. Nothing shows otherwise.
 */
export function CreditsBar({
  credits,
  buying
}: {
  credits: CreditSummary | null
  buying: Buying
}) {
  if (!credits?.planOpen || credits.stop !== 'empty') return null
  const canBuy = buying === 'open' || buying === 'sample'
  return (
    <section
      aria-label="GROS credits"
      className={grosRoot(
        'border-b border-[var(--forest)] bg-[var(--white)] text-[var(--forest)]'
      )}
    >
      <div className="mx-auto flex w-full max-w-[calc(var(--page-max)+var(--space-6)*2)] flex-wrap items-center justify-between gap-[var(--space-4)] px-[var(--space-6)] py-[var(--space-2)]">
        <p className="type-body-strong">
          {creditStopReason(credits)}{' '}
          {canBuy
            ? 'Buy more so GROS can plan and create emails.'
            : moreCredits[buying]}
        </p>
        <ButtonLink
          href="/settings/credits"
          label={canBuy ? 'Buy credits' : 'See credits'}
          kind="outline"
          size="row"
        />
      </div>
    </section>
  )
}
