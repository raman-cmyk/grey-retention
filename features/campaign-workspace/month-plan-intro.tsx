'use client'

import { useContext, useState } from 'react'
import { NavigationLink as Link } from '@/components/gros/navigation-link'
import { CampaignReplyContext } from './reply-context'
import { monthDays } from './contracts'

export function MonthPlanIntro({ month }: { month: string }) {
  const reply = useContext(CampaignReplyContext)
  const [cadence, setCadence] = useState('3')
  const start = month + '-01'
  const end = monthDays(month)
    .filter((day) => day.current)
    .at(-1)?.date
  const title = new Intl.DateTimeFormat('en-US', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC'
  }).format(new Date(start + 'T12:00:00Z'))
  return (
    <form
      className="campaign-month-setup"
      onSubmit={(event) => {
        event.preventDefault()
        const form = new FormData(event.currentTarget)
        const notes = Array.from(form.entries())
          .map(([label, value]) => [label, String(value).trim()])
          .filter(([, value]) => value)
          .map(([label, value]) => `${label}: ${value}`)
        reply?.(
          [
            `Plan my campaigns from ${start} to ${end ?? start} in my store’s timezone.`,
            `Aim for ${cadence} sends a week and keep at most 16 proposals. Check existing sends and approved offers. Explain timing and audience in each campaign goal.`,
            ...notes,
            'Show the full dated plan in a campaign plan card. Leave every campaign as a proposal for review.'
          ].join('\n')
        )
      }}
    >
      <header>
        <h3>Plan {title}</h3>
        <p>Choose what to prioritize in your campaign calendar.</p>
      </header>
      <fieldset>
        <legend>Sends per week</legend>
        <div className="campaign-view-toggle">
          {['1', '2', '3', '4', '5'].map((count) => (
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
      </fieldset>
      <label>
        Offers to promote
        <input
          className="campaign-input"
          name="Offers to promote"
          maxLength={250}
          placeholder="An offer code or free shipping"
        />
      </label>
      <label>
        Key dates
        <input
          className="campaign-input"
          name="Key dates"
          maxLength={250}
          placeholder="Launches, promotions or dates to avoid"
        />
      </label>
      <label>
        Focus products
        <input
          className="campaign-input"
          name="Focus products"
          maxLength={250}
          placeholder="Best sellers or a new product"
        />
      </label>
      <label>
        Anything GROS should know
        <textarea
          className="campaign-input"
          name="Other notes"
          rows={3}
          maxLength={500}
        />
      </label>
      <footer>
        <Link href="/plan/strategy" className="campaign-text-button">
          Open existing strategy
        </Link>
        <button className="campaign-button" disabled={!reply} type="submit">
          Plan my month
        </button>
      </footer>
    </form>
  )
}
