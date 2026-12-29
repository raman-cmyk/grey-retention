'use client'

import { useContext, useEffect, useState } from 'react'
import { Check } from 'lucide-react'
import { NavigationLink as Link } from '@/components/gros/navigation-link'
import { CampaignReplyContext } from './reply-context'
import { monthDays, type CampaignCard } from './contracts'
import { addDays } from './playbooks'
import { setupCall } from './setup-client'
import { setupProducts, type SetupProduct } from './setup-defaults'

type Options = {
  products: SetupProduct[]
  offers: { code: string; percent: number; expiresAt: string | null }[]
}

const fields = {
  offers: 'Offers to promote',
  dates: 'Key dates',
  products: 'Focus products',
  winners: 'Past campaigns to revisit',
  notes: 'Other notes'
}

const shortDate = new Intl.DateTimeFormat('en-US', {
  weekday: 'short',
  month: 'short',
  day: 'numeric',
  timeZone: 'UTC'
})

function dateLabel(date: string) {
  return shortDate.format(new Date(date + 'T12:00:00Z'))
}

function PlanChoice({
  name,
  value,
  label,
  detail,
  selected = false
}: {
  name: string
  value: string
  label: string
  detail?: string
  selected?: boolean
}) {
  return (
    <label className="campaign-month-choice">
      <input
        type="checkbox"
        aria-label={detail ? label + ', ' + detail : label}
        name={name}
        value={value}
        defaultChecked={selected}
      />
      <span className="campaign-month-check" aria-hidden="true">
        <Check size={14} strokeWidth={3} />
      </span>
      <span>
        {label}
        {detail ? <small>{detail}</small> : null}
      </span>
    </label>
  )
}

export function MonthPlanSteps({ current }: { current: 1 | 2 | 3 }) {
  return (
    <ol className="campaign-month-steps" aria-label="Monthly planning steps">
      {['Set up', 'Planning', 'Pick designs'].map((step, index) => (
        <li
          key={step}
          aria-current={index + 1 === current ? 'step' : undefined}
          data-complete={index + 1 < current || undefined}
        >
          <span aria-hidden="true">{index + 1}</span>
          {step}
        </li>
      ))}
    </ol>
  )
}

export function MonthPlanIntro({
  month,
  today,
  holidays,
  cards,
  owner
}: {
  month: string
  today: string
  holidays: readonly { date: string; name: string }[]
  cards: readonly CampaignCard[]
  owner: boolean
}) {
  const reply = useContext(CampaignReplyContext)
  const [cadence, setCadence] = useState(3)
  const [options, setOptions] = useState<Options | null>(null)
  const [optionsFailed, setOptionsFailed] = useState(false)
  useEffect(() => {
    if (!owner) return
    let current = true
    void setupCall<{ options: Options }>({ op: 'options' })
      .then(({ options }) => {
        if (current) setOptions(options)
      })
      .catch(() => {
        if (current) setOptionsFailed(true)
      })
    return () => {
      current = false
    }
  }, [owner])

  const start = month + '-01'
  const days = monthDays(month).filter((day) => day.current)
  const end = days.at(-1)?.date ?? start
  const firstSendDay = start < today ? today : start
  const monthName = new Intl.DateTimeFormat('en-US', {
    month: 'long',
    timeZone: 'UTC'
  }).format(new Date(start + 'T12:00:00Z'))
  const products = setupProducts(options?.products ?? [])
    .sort((a, b) => (b.unitsSold90d ?? 0) - (a.unitsSold90d ?? 0))
    .slice(0, 4)
  const offers = (options?.offers ?? [])
    .filter(
      (offer) =>
        !offer.expiresAt || offer.expiresAt.slice(0, 10) >= firstSendDay
    )
    .slice(0, 6)
  const dates = holidays.filter(
    ({ date }) => date >= firstSendDay && date <= end
  )
  const since = addDays(today, -60)
  const winners = cards
    .flatMap(({ state, id, date, title, results }) => {
      const orders = results?.orders ?? 0
      return state === 'sent' &&
        date &&
        date >= since &&
        date <= today &&
        orders > 0
        ? [{ id, date, title, orders }]
        : []
    })
    .sort((a, b) => b.orders - a.orders)
    .slice(0, 3)
  const eligibleDays = days.filter(({ date }) => date >= firstSendDay).length
  const sends = Math.min(16, Math.round((cadence * eligibleDays) / 7))

  return (
    <form
      className="campaign-month-setup"
      onSubmit={(event) => {
        event.preventDefault()
        const form = new FormData(event.currentTarget)
        const notes = Object.values(fields).flatMap((name) => {
          const values = form
            .getAll(name)
            .map((value) => String(value).trim())
            .filter(Boolean)
          return values.length ? [name + ': ' + values.join('; ')] : []
        })
        reply?.(
          `Plan my campaigns from ${firstSendDay} to ${end} in my store’s timezone, with about ${cadence} sends per week.`,
          [
            `Planning dates: ${firstSendDay} to ${end}. Aim for ${cadence} sends a week and keep at most 16 proposals. Check existing sends and approved offers. Explain timing and audience in each campaign goal.`,
            ...notes,
            'Use any selected past campaigns as inspiration and adapt them to this month. Check each selected offer against the applicable discount and expiration rules. Show the full dated plan in a campaign plan card. Leave every campaign as a proposal for review.'
          ].join('\n')
        )
      }}
    >
      <p className="campaign-month-description">
        Choose what to prioritize in your campaign calendar.
      </p>
      <fieldset aria-labelledby="campaign-month-cadence">
        <div className="campaign-month-label">
          <span id="campaign-month-cadence">Sends per week</span>
          <small>
            {cadence} a week · about {sends} emails
          </small>
        </div>
        <div className="campaign-month-cadence">
          <span>Recommended · 3 sends</span>
          <div
            role="group"
            aria-label="Choose a weekly cadence"
            className="campaign-month-cadence-control"
          >
            {[1, 2, 3, 4, 5].map((count) => (
              <button
                key={count}
                type="button"
                aria-pressed={cadence === count}
                onClick={() => setCadence(count)}
              >
                {count}
              </button>
            ))}
          </div>
        </div>
      </fieldset>
      <fieldset aria-labelledby="campaign-month-offers">
        <div className="campaign-month-label">
          <span id="campaign-month-offers">Offers to promote</span>
          <small>Choose offers for GROS to consider</small>
        </div>
        <div className="campaign-month-options">
          {offers.map((offer) => (
            <PlanChoice
              key={offer.code}
              name={fields.offers}
              value={offer.code}
              label={offer.percent + '% off'}
              detail={offer.code}
            />
          ))}
          <input
            aria-label="Add an offer"
            className="campaign-input"
            name={fields.offers}
            maxLength={250}
            placeholder="Add an offer"
          />
          {owner && !options ? (
            <p role="status" className="campaign-month-notice">
              {optionsFailed
                ? 'Saved offers and products are unavailable. Enter them below.'
                : 'Loading saved offers and products…'}
            </p>
          ) : null}
        </div>
      </fieldset>
      <fieldset aria-labelledby="campaign-month-dates">
        <div className="campaign-month-label">
          <span id="campaign-month-dates">Key dates</span>
          <small>Holidays and events for {monthName}</small>
        </div>
        <div className="campaign-month-options">
          {dates.map((date) => (
            <PlanChoice
              key={date.date + date.name}
              name={fields.dates}
              value={date.date + ' ' + date.name}
              label={date.name}
              detail={dateLabel(date.date)}
              selected
            />
          ))}
          <input
            aria-label="Add a key date"
            className="campaign-input"
            name={fields.dates}
            maxLength={250}
            placeholder="Add your own"
          />
        </div>
      </fieldset>
      <fieldset aria-labelledby="campaign-month-products">
        <div className="campaign-month-label">
          <span id="campaign-month-products">Focus products</span>
          <small>Choose products to feature this month</small>
        </div>
        <div className="campaign-month-options">
          {products.map((product) => (
            <PlanChoice
              key={product.id}
              name={fields.products}
              value={product.title}
              label={product.title}
            />
          ))}
          <input
            aria-label="Add a focus product"
            className="campaign-input"
            name={fields.products}
            maxLength={250}
            placeholder="Pick your own"
          />
        </div>
      </fieldset>
      <fieldset aria-labelledby="campaign-month-winners">
        <div className="campaign-month-label">
          <span id="campaign-month-winners">Re-send your winners</span>
          <small>Past campaigns to adapt for this month</small>
        </div>
        <div className="campaign-month-options campaign-month-winners">
          {winners.length ? (
            winners.map((card) => (
              <PlanChoice
                key={card.id}
                name={fields.winners}
                value={card.date + ' ' + card.title}
                label={card.title}
                detail={
                  dateLabel(card.date) +
                  ' · ' +
                  card.orders +
                  (card.orders === 1 ? ' order' : ' orders')
                }
              />
            ))
          ) : (
            <p className="campaign-month-notice">
              No recent campaigns with recorded orders.
            </p>
          )}
        </div>
      </fieldset>
      <div className="campaign-month-row">
        <label className="campaign-month-label" htmlFor="campaign-month-notes">
          Anything GROS should know
        </label>
        <textarea
          id="campaign-month-notes"
          className="campaign-input"
          name={fields.notes}
          placeholder="e.g. We’re low on gift sets until the 10th"
          rows={3}
          maxLength={500}
        />
      </div>
      <footer className="campaign-modal-footer">
        <span>
          Nothing sends until you approve.{' '}
          <Link href="/plan/strategy" className="campaign-text-button">
            Open existing strategy
          </Link>
        </span>
        <button
          className="campaign-button"
          disabled={!reply || !eligibleDays}
          type="submit"
        >
          Plan my month
        </button>
      </footer>
    </form>
  )
}
