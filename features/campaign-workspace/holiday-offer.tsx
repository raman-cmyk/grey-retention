'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { NavigationLink as Link } from '@/components/gros/navigation-link'
import { needDefinitions } from '@/features/needs/registry'
import { setupCall } from './setup-client'
import type { SetupInput } from './setup-contract'

type Offer = { code: string; percent: number; expiresAt?: string | null }
export type OfferChoice = Pick<SetupInput, 'offerCode' | 'referenceOffer'>
export const noOffer: OfferChoice = { offerCode: null, referenceOffer: 'none' }

/** What the setup starts with for a holiday, until the owner says more. */
export function holidaySeed(
  holiday: string,
  date: string,
  today: string
): Partial<SetupInput> {
  const day = new Date(`${date}T12:00:00Z`).toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    timeZone: 'UTC'
  })
  const brief =
    `Our ${holiday.slice(0, 180)} email for ${day}. Write it for this day, whatever holiday the original design is about.`.slice(
      0,
      300
    )
  return {
    title: `${holiday} email`.slice(0, 120),
    brief,
    // GROS wrote it, so it is not the owner's reason to buy (ANGLE-008).
    prefill: brief,
    // A holiday that is today still goes out today, not tomorrow.
    ...(date === today ? { date, time: '18:00' } : {}),
    ...noOffer
  }
}

const unread =
  'Your codes could not be read. You can choose one after the design.'

/** The owner's approved codes that still work on this day. */
async function readOffers(date: string) {
  const { options } = await setupCall<{
    options: { offers: Offer[]; offersUnread?: boolean }
  }>({ op: 'options' })
  if (options.offersUnread) throw new Error(unread)
  return options.offers.filter(
    ({ expiresAt }) => !expiresAt || expiresAt.slice(0, 10) >= date
  )
}

/** Asked above the holiday designs. Only codes that still work that day. */
export function HolidayOffer({
  holiday,
  date,
  value,
  onChange
}: {
  holiday: string
  date: string
  value: OfferChoice | null
  onChange: (choice: OfferChoice) => void
}) {
  const id = useId()
  const [offers, setOffers] = useState<Offer[] | null>(null)
  const [error, setError] = useState('')
  const yes = !!value && value.referenceOffer !== 'none'
  /** Yes is still the answer, when the codes arrive late. */
  const planning = useRef(yes)
  async function plan() {
    planning.current = true
    onChange({ offerCode: value?.offerCode ?? null, referenceOffer: undefined })
    if (offers) return
    setError('')
    try {
      const usable = await readOffers(date)
      setOffers(usable)
      if (planning.current && usable.length === 1)
        onChange({ offerCode: usable[0]!.code, referenceOffer: undefined })
    } catch {
      setError(unread)
    }
  }
  // Back from the next step with Yes already answered: read the codes again.
  const answered = useRef(yes)
  useEffect(() => {
    if (!answered.current) return
    let live = true
    readOffers(date).then(
      (usable) => live && setOffers(usable),
      () => live && setError(unread)
    )
    return () => {
      live = false
    }
  }, [date])
  return (
    <div
      className="campaign-holiday-offer"
      role="group"
      aria-labelledby={`${id}-question`}
    >
      <strong id={`${id}-question`}>
        Are you planning a special offer for {holiday}?
      </strong>
      <div>
        <button type="button" aria-pressed={yes} onClick={() => void plan()}>
          Yes
        </button>
        <button
          type="button"
          aria-pressed={!!value && !yes}
          onClick={() => {
            planning.current = false
            onChange(noOffer)
          }}
        >
          No offer
        </button>
        {!yes ? null : error ? (
          <span role="alert">{error}</span>
        ) : !offers ? (
          <span role="status">Reading your codes…</span>
        ) : offers.length ? (
          <select
            className="campaign-input"
            aria-label="Discount code"
            value={value?.offerCode ?? ''}
            onChange={(event) =>
              onChange({
                offerCode: event.target.value || null,
                referenceOffer: undefined
              })
            }
          >
            <option value="">Choose a code</option>
            {offers.map(({ code, percent }) => (
              <option key={code} value={code}>
                {percent}% off · {code}
              </option>
            ))}
          </select>
        ) : (
          <span>
            No code works on that day.{' '}
            <Link href={needDefinitions.codes.fix!.href}>Add a code</Link>
          </span>
        )}
      </div>
    </div>
  )
}
