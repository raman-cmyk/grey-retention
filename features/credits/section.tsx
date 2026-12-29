import type { Route } from 'next'
import type { ReactNode } from 'react'
import { ButtonLink } from '@/components/gros/button'
import { Card } from '@/components/gros/card'
import { formatBrandDate, validTimezone } from '@/lib/brand-time'
import { BuyCredits } from './buy'
import type { Buying } from './buying'
import { RefreshFrame } from './refresh'
import {
  creditCount,
  creditNotices,
  creditStopReason,
  creditsUsed,
  creditWords,
  usualCredits,
  type CreditSummary,
  type CreditUsage
} from './summary'
import { UsedRows, type UsedRow } from './used'

/**
 * Settings, Credits (GROS-CREDITS-001, redrawn by CREDITS-002): what is
 * left, what used it, what work usually takes, and buying more on the
 * payment company's page. Credits follow what the AI really used, so no
 * job has a price here.
 */
export type CreditsView = {
  /** Null when they could not be read. */
  credits: CreditSummary | null
  usage?: CreditUsage | null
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

const day = (date: Date, timeZone: string) =>
  date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone })

/** A plan covers 15 days from its first one. */
function planDays(startsOn: string) {
  const first = new Date(`${startsOn}T12:00:00Z`)
  const last = new Date(first.getTime() + 14 * 86_400_000)
  return `${day(first, 'UTC')} to ${day(last, 'UTC')}`
}

const kindWords = {
  email: 'Email',
  plan: '15-day plan',
  popup: 'Popup',
  chat: '',
  other: 'Reading your brand, checks and tests'
}
const unnamed = {
  email: 'Email',
  plan: 'Your plan',
  popup: 'Removed popup',
  chat: 'GROS chat',
  other: 'Background work'
}

function usedRows(usage: CreditUsage, timezone: string): UsedRow[] {
  const zone = validTimezone(timezone)
  return usage.jobs.map((job) => ({
    key: `${job.kind}:${job.ref}`,
    date: day(new Date(job.at), zone),
    name:
      job.name ?? (job.startsOn ? planDays(job.startsOn) : unnamed[job.kind]),
    // An email without a name of its own says what it is once.
    kind: job.kind === 'email' && !job.name ? '' : kindWords[job.kind],
    credits: creditsUsed(job.micro)
  }))
}

/** What was bought or added last and is not used up yet. */
function boughtTotal(credits: CreditSummary) {
  let total = 0
  for (const entry of credits.added) {
    if (total >= credits.boughtLeftMicro) break
    if (entry.micro > 0) total += entry.micro
  }
  return Math.max(total, credits.boughtLeftMicro)
}

export function CreditsSection({
  credits,
  usage = null,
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
      <Card>
        <p className="type-body text-[var(--stone)]">
          Your credits could not be read just now. Open Settings again in a
          minute.
        </p>
      </Card>
    )
  // Nobody is asked to buy again while their payment is on its way.
  const checking = notice === 'checking'
  const stopped = checking ? null : creditStopReason(credits)
  const left = credits.freeLeftMicro + credits.boughtLeftMicro
  const usual = usage?.usual ?? {}
  const emails = usual.email ? Math.floor(left / usual.email) : 0
  const ends = formatBrandDate(credits.endsAt, timezone)
  const canBuy = buying === 'open' || buying === 'sample'
  const total = boughtTotal(credits)
  const rows = usage ? usedRows(usage, timezone) : []
  const side = Boolean(usual.email || usual.plan || credits.added.length)
  return (
    <div className="flex flex-col gap-[var(--space-5)]">
      <Card label="Credits left">
        <div className="flex flex-col gap-[var(--space-7)]">
          {words ? (
            <p role="status" className="type-body-strong">
              {words}
            </p>
          ) : null}
          {notice === 'added' ? <RefreshFrame /> : null}
          <div className="flex flex-wrap items-end justify-between gap-[var(--space-6)]">
            <div className="flex flex-col gap-[var(--space-2)]">
              <p className="type-heading text-5xl tabular-nums">
                {creditWords(left)} left
              </p>
              {stopped ? (
                <p className="type-body text-[var(--signal-ink)]">{stopped}</p>
              ) : emails && credits.planOpen ? (
                <p className="type-body text-[var(--stone)]">
                  Enough for about {emails.toLocaleString('en-US')} new{' '}
                  {emails === 1 ? 'email' : 'emails'}
                </p>
              ) : null}
            </div>
            {checking && session ? (
              <ButtonLink
                href={
                  `/settings/credits?session=${encodeURIComponent(session)}` as Route
                }
                label="Check again"
                kind="outline"
              />
            ) : credits.planOpen && !checking && canBuy ? (
              <BuyCredits
                sample={buying === 'sample'}
                usualEmailMicro={usual.email}
              />
            ) : null}
          </div>
          <div className="grid gap-x-[var(--space-12)] gap-y-[var(--space-6)] md:grid-cols-2">
            <Meter
              label="This month"
              left={credits.freeLeftMicro}
              of={credits.includedMicro}
            >
              {!credits.planOpen
                ? 'Your plan has ended, so there are no monthly credits. Ask GROS support to start it again.'
                : `${creditCount(credits.includedMicro)} new credits ${ends ? `on ${ends}` : 'every month'}`}
            </Meter>
            <Meter label="Bought" left={credits.boughtLeftMicro} of={total}>
              {credits.planOpen && !checking && !canBuy
                ? buying === 'not_owner'
                  ? 'Only this workspace’s owner buys credits.'
                  : 'Buying credits is not open yet. Ask GROS support if you need more.'
                : 'Used after the monthly ones. They never end'}
            </Meter>
          </div>
        </div>
      </Card>
      <div
        className={
          side
            ? 'grid items-start gap-[var(--space-5)] xl:grid-cols-2'
            : undefined
        }
      >
        <Card label="Used this month">
          <Heading value={creditsUsed(credits.usedMicro)}>
            Used this month
          </Heading>
          {rows.length ? (
            <UsedRows rows={rows} />
          ) : (
            <p className="type-body text-[var(--stone)]">
              {credits.usedMicro > 0
                ? 'What used them could not be read just now.'
                : 'Nothing yet.'}
            </p>
          )}
        </Card>
        {side ? (
          <div className="flex min-w-0 flex-col gap-[var(--space-5)]">
            {usual.email || usual.plan ? (
              <Card label="What work usually uses">
                <Heading>What work usually uses</Heading>
                <dl>
                  {usual.email ? (
                    <Usual name="Email" micro={usual.email} />
                  ) : null}
                  {usual.plan ? (
                    <Usual name="15-day plan" micro={usual.plan} />
                  ) : null}
                </dl>
              </Card>
            ) : null}
            {credits.added.length ? (
              <Card label="Credits added">
                <Heading>Credits added</Heading>
                <ul>
                  {credits.added.map((entry) => (
                    <li
                      key={entry.id}
                      className="type-body flex min-h-12 items-center gap-[var(--space-4)] border-t border-[var(--line)]"
                    >
                      <span className="type-caption w-24 text-[var(--stone)]">
                        {formatBrandDate(entry.at, timezone)}
                      </span>
                      <span className="flex-1">{addedWords[entry.kind]}</span>
                      <span className="type-body-strong tabular-nums">
                        {creditCount(entry.micro)}
                      </span>
                    </li>
                  ))}
                </ul>
              </Card>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  )
}

function Heading({ children, value }: { children: ReactNode; value?: string }) {
  return (
    <div className="type-heading flex items-baseline justify-between gap-[var(--space-4)] pb-[var(--space-4)] text-xl">
      <h3>{children}</h3>
      {value ? <span className="tabular-nums">{value}</span> : null}
    </div>
  )
}

function Usual({ name, micro }: { name: string; micro: number }) {
  return (
    <div className="type-body flex min-h-12 items-center justify-between gap-[var(--space-4)] border-t border-[var(--line)]">
      <dt>{name}</dt>
      <dd className="type-body-strong tabular-nums">
        About {usualCredits(micro)}
      </dd>
    </div>
  )
}

/** Credits left of a full amount, as a bar. */
function Meter({
  label,
  left,
  of,
  children
}: {
  label: string
  left: number
  of: number
  children: ReactNode
}) {
  const words = of ? `${creditCount(left)} of ${creditCount(of)}` : '0'
  return (
    <div className="flex flex-col gap-[var(--space-2)]">
      <div className="type-body-strong flex justify-between gap-[var(--space-3)] tabular-nums">
        <span>{label}</span>
        <span>{words}</span>
      </div>
      <div
        role="img"
        aria-label={`${label}: ${words} credits left`}
        className="h-3 overflow-hidden rounded-[var(--radius-pill)] bg-[var(--line)]"
      >
        <div
          className="h-full rounded-[var(--radius-pill)] bg-[var(--forest)]"
          style={{ width: `${of ? Math.min(100, (left / of) * 100) : 0}%` }}
        />
      </div>
      <p className="type-caption text-[var(--stone)]">{children}</p>
    </div>
  )
}
