'use client'

import type { Route } from 'next'
import { NavigationLink as Link } from '@/components/gros/navigation-link'
import { campaignIcon } from './chat-ui'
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
  holidays,
  day,
  clearDay,
  onSelect
}: {
  cards: CampaignCard[]
  holidays: readonly { date: string; name: string }[]
  day: string | null
  clearDay: () => void
  onSelect: (card: CampaignCard) => void
}) {
  const rows = cards
    .filter((card) => !day || card.date === day)
    .sort(compareCampaigns)
  return (
    <section className="campaign-month-list" aria-label="Campaign list">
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
        <ul>
          {rows.map((card) => {
            const Icon = campaignIcon[card.channel]
            const holiday = holidays.find((entry) => entry.date === card.date)
            const status =
              card.state === 'scheduled'
                ? 'In Klaviyo'
                : card.state === 'ready'
                  ? 'Designed'
                  : (card.statusLabel ?? campaignStateLabels[card.state])
            return (
              <li key={card.id}>
                <button
                  className={`campaign-list-row state-${card.state}`}
                  type="button"
                  onClick={() => onSelect(card)}
                >
                  <span className="campaign-list-date">
                    {card.date ? dayLabel(card.date) : 'Unscheduled'}
                  </span>
                  <Icon size={16} aria-hidden="true" />
                  <span className="sr-only">{formatLabel[card.channel]}</span>
                  <strong>{card.title}</strong>
                  {holiday ? (
                    <span className="campaign-list-holiday">
                      {holiday.name}
                    </span>
                  ) : null}
                  <span className={`campaign-list-status status-${card.state}`}>
                    {status}
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      ) : (
        <p className="campaign-table-empty">
          {day ? 'No campaigns on this day.' : 'No dated campaigns this month.'}
        </p>
      )}
    </section>
  )
}

const number = new Intl.NumberFormat('en')
const percent = new Intl.NumberFormat('en', {
  style: 'percent',
  maximumFractionDigits: 1
})

export function SentCampaignDetails({ card }: { card: CampaignCard }) {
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
      {providerId ? (
        <Link
          className="campaign-text-button"
          href={`/results/campaigns/${encodeURIComponent(providerId)}` as Route}
        >
          View full results
        </Link>
      ) : null}
    </section>
  )
}

export function SentCampaignActions({
  card,
  reuse
}: {
  card: CampaignCard
  reuse?: () => void
}) {
  const canResend = card.klaviyoCampaignId && card.channel !== 'sms'
  if (!canResend && !reuse) return null
  return (
    <div className="campaign-sent-actions">
      <div className="campaign-view-actions">
        {canResend ? (
          <details className="campaign-resend">
            <summary className="campaign-button secondary">
              Resend to non-openers
            </summary>
            <div className="campaign-resend-info">
              <p>
                In Klaviyo, clone the original campaign. Send the clone to
                current subscribers who received that campaign and neither
                opened nor clicked it.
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
            </div>
          </details>
        ) : null}
        {reuse ? (
          <button type="button" className="campaign-button" onClick={reuse}>
            Use again
          </button>
        ) : null}
      </div>
    </div>
  )
}

export function CampaignProgress({ card }: { card: CampaignCard }) {
  const steps = ['Planned', 'Designed', 'In Klaviyo', 'Sent']
  const active =
    card.state === 'sent'
      ? 3
      : card.state === 'scheduled'
        ? 2
        : card.state === 'ready'
          ? 1
          : 0
  return (
    <div className="campaign-panel-progress">
      <strong>
        {steps[active]} · {active + 1} of {steps.length}
      </strong>
      <ol className="campaign-delivery-steps" aria-label="Stages">
        {steps.map((step, index) => (
          <li
            key={step}
            data-reached={index <= active}
            aria-current={index === active ? 'step' : undefined}
          >
            {step}
          </li>
        ))}
      </ol>
    </div>
  )
}
