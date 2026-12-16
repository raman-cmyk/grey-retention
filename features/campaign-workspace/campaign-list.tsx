'use client'

import type { Route } from 'next'
import { NavigationLink as Link } from '@/components/gros/navigation-link'
import {
  campaignStateLabels,
  compareCampaigns,
  formatLabel,
  type CampaignCard
} from './contracts'

function dayLabel(date: string) {
  return new Intl.DateTimeFormat('en', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC'
  }).format(new Date(`${date}T12:00:00Z`))
}

export function CampaignList({
  cards,
  day,
  clearDay,
  onSelect
}: {
  cards: CampaignCard[]
  day: string | null
  clearDay: () => void
  onSelect: (card: CampaignCard) => void
}) {
  const rows = cards
    .filter((card) => !day || card.date === day)
    .sort(compareCampaigns)
  return (
    <div className="campaign-month-list">
      {day ? (
        <div className="campaign-list-day">
          <strong>{dayLabel(day)}</strong>
          <button
            className="campaign-text-button"
            type="button"
            onClick={clearDay}
          >
            Show full month
          </button>
        </div>
      ) : null}
      {rows.length ? (
        <div className="campaign-table-scroll">
          <table aria-label="Campaign list">
            <thead>
              <tr>
                <th scope="col">Date</th>
                <th scope="col">Campaign</th>
                <th scope="col">Format</th>
                <th scope="col">Status</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((card) => (
                <tr key={card.id}>
                  <td>
                    {dayLabel(card.date!)}
                    {card.time ? ` · ${card.time}` : ''}
                  </td>
                  <th scope="row">
                    <button
                      type="button"
                      className="campaign-list-open"
                      onClick={() => onSelect(card)}
                    >
                      {card.title}
                    </button>
                  </th>
                  <td>{formatLabel[card.channel]}</td>
                  <td>
                    <span className={`campaign-status status-${card.state}`}>
                      {card.statusLabel ?? campaignStateLabels[card.state]}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="campaign-table-empty">
          {day ? 'No campaigns on this day.' : 'No dated campaigns this month.'}
        </p>
      )}
    </div>
  )
}

const number = new Intl.NumberFormat('en')
const percent = new Intl.NumberFormat('en', {
  style: 'percent',
  maximumFractionDigits: 1
})

export function SentCampaignDetails({
  card,
  reuse
}: {
  card: CampaignCard
  reuse?: () => void
}) {
  const result = card.results
  const currency =
    result?.currency && /^[A-Z]{3}$/.test(result.currency)
      ? result.currency
      : null
  const money = currency
    ? new Intl.NumberFormat('en', { style: 'currency', currency })
    : null
  const metrics = result
    ? [
        [
          'Revenue',
          result.revenue == null || !money ? '—' : money.format(result.revenue)
        ],
        ['Orders', result.orders == null ? '—' : number.format(result.orders)],
        [
          'Opened',
          result.openRate == null ? '—' : percent.format(result.openRate)
        ],
        [
          'Clicked',
          result.clickRate == null ? '—' : percent.format(result.clickRate)
        ]
      ]
    : []
  const providerId = card.klaviyoCampaignId
  return (
    <section className="campaign-sent-details" aria-label="Campaign results">
      <h3>Results</h3>
      {metrics.length ? (
        <dl className="campaign-results-metrics">
          {metrics.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <p>Klaviyo results are still unavailable for this campaign.</p>
      )}
      {result?.recipients != null ? (
        <p>{number.format(result.recipients)} recipients</p>
      ) : null}
      {result?.topSection ? (
        <p>
          Most clicked section{' '}
          <strong>{result.topSection.replace(/[-_]/g, ' ')}</strong>
        </p>
      ) : null}
      {result?.readAt ? (
        <p>
          Last Klaviyo sync{' '}
          <time dateTime={result.readAt}>
            {new Date(result.readAt).toLocaleString()}
          </time>
        </p>
      ) : null}
      <div className="campaign-view-actions">
        {providerId ? (
          <>
            <Link
              className="campaign-text-button"
              href={
                `/results/campaigns/${encodeURIComponent(providerId)}` as Route
              }
            >
              View full results
            </Link>
          </>
        ) : null}
        {reuse ? (
          <button type="button" className="campaign-button" onClick={reuse}>
            Use again
          </button>
        ) : null}
      </div>
      {providerId && card.channel !== 'sms' ? (
        <details className="campaign-resend">
          <summary>Resend to non-openers</summary>
          <p>
            In Klaviyo, clone the original campaign. Send the clone to current
            subscribers who received that campaign and neither opened nor
            clicked it.
          </p>
          <div className="campaign-view-actions">
            <a
              className="campaign-text-button"
              href="https://www.klaviyo.com/campaigns"
              target="_blank"
              rel="noreferrer"
            >
              Open Klaviyo campaigns
            </a>
            <a
              className="campaign-text-button"
              href="https://help.klaviyo.com/hc/en-us/articles/115005257928"
              target="_blank"
              rel="noreferrer"
            >
              Klaviyo resend guide
            </a>
          </div>
        </details>
      ) : null}
    </section>
  )
}

export function CampaignProgress({ card }: { card: CampaignCard }) {
  const steps = ['Planned', 'Draft ready', 'Scheduled', 'Sent']
  const active =
    card.state === 'sent'
      ? 3
      : card.state === 'scheduled'
        ? 2
        : card.state === 'ready'
          ? 1
          : 0
  return (
    <ol className="campaign-delivery-steps" aria-label="Campaign progress">
      {steps.map((step, index) => (
        <li key={step} aria-current={index === active ? 'step' : undefined}>
          {step}
        </li>
      ))}
    </ol>
  )
}
