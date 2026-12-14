import { ArrowUpRight, Wallet } from 'lucide-react'
import type { ReactNode } from 'react'
import { ButtonLink } from '@/components/gros/button'
import { count } from '@/features/audiences/insights'
import type { AudiencesView } from '@/features/audiences/read-model'
import { savingsSegmentName } from '@/lib/providers/klaviyo/savings'
import { usd } from './klaviyo-plan'
import { savingsCard, type SavingsCard } from './savings-card'
import { SuppressButton } from './suppress-button'

/**
 * AUD-HOME-002: the Home "Lower your Klaviyo bill" card. GROS finds the
 * profiles that cost money and never engage (its own segment in Klaviyo),
 * works out the cheaper plan they leave room for, and shows the monthly
 * saving. Hidden when there is nothing to save.
 */
export function KlaviyoSavings({
  view,
  owner
}: {
  view: AudiencesView
  owner: boolean
}) {
  const card = savingsCard(view, owner)
  if (!card) return null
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
          <Body card={card} />
        </div>
      </div>
      <Actions card={card} owner={owner} />
    </section>
  )
}

const line = 'mt-1 text-sm leading-6 break-words text-[var(--stone)]'
const people = (n: number) => `${count(n)} ${n === 1 ? 'profile' : 'profiles'}`
const sampleNote = (sample: boolean) => (sample ? ' Sample numbers.' : '')

function Body({ card }: { card: SavingsCard }) {
  switch (card.state) {
    case 'connect':
      return (
        <p className={line}>
          Connect live Klaviyo and GROS finds the profiles you pay for that
          never engage.
        </p>
      )
    case 'checking':
      return (
        <p className={line}>
          GROS is checking your Klaviyo plan and who never engages.
        </p>
      )
    case 'counting':
      return (
        <p className={line}>
          GROS built the segment “{savingsSegmentName}” in your Klaviyo. Klaviyo
          is still counting it; your saving shows here soon.
          {sampleNote(card.sample)}
        </p>
      )
    case 'saves':
      return (
        <>
          <p className="mt-1 text-2xl font-semibold tracking-[-0.02em] text-[var(--forest)]">
            Save {usd(card.usdPerMonth)}/month
          </p>
          <p className={line}>
            <strong className="font-semibold text-[var(--ink)]">
              {people(card.people)}
            </strong>{' '}
            got 5+ of your emails in 180 days and never opened, clicked or
            ordered. Suppress them and you need the {count(card.to.profiles)}
            -profile plan ({usd(card.to.usd)}) instead of{' '}
            {count(card.from.profiles)} ({usd(card.from.usd)}).
          </p>
          <p className="mt-1 text-xs text-[var(--stone)]">
            Klaviyo Email plan list prices.{sampleNote(card.sample)}
          </p>
        </>
      )
    case 'unpriced':
      return (
        <p className={line}>
          <strong className="font-semibold text-[var(--ink)]">
            {people(card.people)}
          </strong>{' '}
          got 5+ of your emails in 180 days and never opened, clicked or
          ordered. GROS cannot price your Klaviyo plan (it is not a standard
          US-dollar Email plan), but suppressing them lowers your active profile
          count.{sampleNote(card.sample)}
        </p>
      )
    case 'fix':
      return (
        <p className={line}>
          {card.problem === 'no_usage_access'
            ? 'Give your Klaviyo key read access to Usage, so GROS can see your plan and work out the saving.'
            : 'Give your Klaviyo key write access to Segments, so GROS can find the profiles that never engage.'}
        </p>
      )
    case 'segment_changed':
      return (
        <p className={line}>
          Someone changed the rules of “{savingsSegmentName}” in Klaviyo, so
          GROS no longer trusts its count. Delete that segment in Klaviyo and
          GROS builds it again.
        </p>
      )
    case 'writes_off':
      return (
        <p className={line}>
          GROS cannot build its segment in Klaviyo while writing to Klaviyo is
          switched off.
        </p>
      )
  }
}

function Actions({
  card,
  owner
}: {
  card: SavingsCard
  owner: boolean
}): ReactNode {
  if (card.state === 'connect')
    return (
      <ButtonLink
        kind="main"
        size="row"
        href="/settings#klaviyo"
        label={card.reconnect ? 'Reconnect Klaviyo' : 'Connect Klaviyo'}
      />
    )
  if (card.state === 'fix')
    return (
      <ButtonLink
        kind="main"
        size="row"
        href="/settings#klaviyo"
        label="Update Klaviyo key"
      />
    )
  if (card.state !== 'saves' && card.state !== 'unpriced') return null
  return (
    <div className="flex flex-wrap items-center gap-3">
      {!card.sample ? (
        <a
          href="https://www.klaviyo.com/lists"
          target="_blank"
          rel="noreferrer"
          className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-[var(--forest)] underline"
        >
          See them in Klaviyo <ArrowUpRight size={15} aria-hidden />
        </a>
      ) : null}
      {owner ? (
        <SuppressButton
          people={card.people}
          sample={card.sample}
          saving={
            card.state === 'saves' ? `${usd(card.usdPerMonth)}/month` : null
          }
        />
      ) : (
        <p className="text-sm text-[var(--stone)]">
          Ask the workspace owner to suppress them.
        </p>
      )}
    </div>
  )
}
