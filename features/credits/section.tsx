import type { Route } from 'next'
import { ActionButton } from '@/components/gros/action'
import { ButtonLink } from '@/components/gros/button'
import { formatBrandDate } from '@/lib/brand-time'
import { buyCredits } from './actions'
import type { Buying } from './buying'
import { RefreshFrame } from './refresh'
import {
  creditMoney,
  creditNotices,
  creditPacks,
  creditStopReason,
  type CreditSummary
} from './summary'

/**
 * GROS-CREDITS-001: Settings, Credits. What is left, what comes back each
 * month, and buying more on the payment company's page.
 */
export type CreditsView = {
  /** Null when they could not be read. */
  credits: CreditSummary | null
  buying: Buying
  timezone: string
  /** A key of `creditNotices`, after the payment page. */
  notice?: string
  /** The checkout that is still being confirmed. */
  session?: string
}

const addedWords = {
  purchase: 'Bought',
  gift: 'Added by GROS',
  removed: 'Removed by GROS'
}

export function CreditsSection({
  credits,
  buying,
  timezone,
  notice,
  session
}: CreditsView) {
  const words =
    notice && Object.hasOwn(creditNotices, notice)
      ? creditNotices[notice]
      : null
  if (!credits)
    return (
      <p className="type-body text-[var(--stone)]">
        Your credits could not be read just now. Open Settings again in a
        minute.
      </p>
    )
  const ends = formatBrandDate(credits.endsAt, timezone)
  // Nobody is asked to buy again while their payment is on its way.
  const checking = notice === 'checking'
  const stopped = checking ? null : creditStopReason(credits)
  return (
    <div className="flex flex-col gap-[var(--space-8)]">
      {words ? (
        <p role="status" className="type-body-strong">
          {words}
        </p>
      ) : null}
      {notice === 'added' ? <RefreshFrame /> : null}
      {checking && session ? (
        <ButtonLink
          href={
            `/settings/credits?session=${encodeURIComponent(session)}` as Route
          }
          label="Check again"
          kind="outline"
          size="row"
        />
      ) : null}
      <div className="flex flex-col gap-[var(--space-2)]">
        <p className="type-heading text-4xl">
          {creditMoney(credits.freeLeftMicro + credits.boughtLeftMicro)} left
        </p>
        {credits.planOpen ? (
          <p className="type-body text-[var(--stone)]">
            {creditMoney(credits.freeLeftMicro)} of your{' '}
            {creditMoney(credits.includedMicro)} free credits.{' '}
            {ends
              ? `They start again on ${ends}.`
              : 'You get new ones every month.'}
          </p>
        ) : (
          <p className="type-body text-[var(--stone)]">
            Your plan has ended, so there are no free credits. Ask GROS support
            to start it again.
          </p>
        )}
        <p className="type-body text-[var(--stone)]">
          {creditMoney(credits.boughtLeftMicro)} of extra credits. They stay
          until you use them, after the free ones.
        </p>
        <p className="type-body text-[var(--stone)]">
          {creditMoney(credits.usedMicro)} used this month.
        </p>
        {stopped ? (
          <p className="type-body text-[var(--signal-ink)]">{stopped}</p>
        ) : null}
      </div>
      {credits.planOpen && !checking ? <Buy buying={buying} /> : null}
      {credits.added.length ? (
        <div className="flex flex-col gap-[var(--space-3)]">
          <h3 className="type-body-strong text-xl">Credits added</h3>
          <ul className="flex flex-col gap-[var(--space-2)]">
            {credits.added.map((entry) => (
              <li
                key={entry.id}
                className="type-body flex flex-wrap gap-x-[var(--space-4)]"
              >
                <span className="w-28 text-[var(--stone)]">
                  {formatBrandDate(entry.at, timezone)}
                </span>
                <span className="w-20 tabular-nums">
                  {creditMoney(entry.micro)}
                </span>
                <span>{addedWords[entry.kind]}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  )
}

function Buy({ buying }: { buying: Buying }) {
  if (buying === 'not_owner')
    return (
      <p className="type-body text-[var(--stone)]">
        Only this workspace’s owner buys credits.
      </p>
    )
  if (buying === 'closed')
    return (
      <p className="type-body text-[var(--stone)]">
        Buying credits is not open yet. Ask GROS support if you need more.
      </p>
    )
  return (
    <ActionButton action={buyCredits} label="Buy credits">
      <fieldset className="flex flex-col gap-[var(--space-3)]">
        <legend className="type-body-strong mb-[var(--space-3)] text-xl">
          Buy more credits
        </legend>
        <div className="flex flex-wrap gap-[var(--space-6)]">
          {creditPacks.map((amount, i) => (
            <label
              key={amount}
              className="type-body flex min-h-11 items-center gap-[var(--space-2)]"
            >
              <input
                type="radio"
                name="amount"
                value={amount}
                defaultChecked={i === 0}
              />
              ${amount}
            </label>
          ))}
        </div>
        <p className="type-caption text-[var(--stone)]">
          {buying === 'sample'
            ? 'Test payment. No money is taken.'
            : 'You pay by card on Stripe’s page. $20 buys $20 of credits.'}
        </p>
      </fieldset>
    </ActionButton>
  )
}
