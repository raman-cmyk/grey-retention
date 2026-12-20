'use client'

import type { Route } from 'next'
import { ChevronRight, Trash2 } from 'lucide-react'
import { NavigationLink as Link } from '@/components/gros/navigation-link'
import { campaignIcon } from './chat-ui'
import { compareCampaigns, formatLabel, type CampaignCard } from './contracts'

function dayLabel(date: string) {
  return new Intl.DateTimeFormat('en', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC'
  }).format(new Date(`${date}T12:00:00Z`))
}

const stages = ['Planned', 'Reference picked', 'Designed', 'In Klaviyo', 'Sent']
const number = new Intl.NumberFormat('en')

export function campaignStage(card: CampaignCard) {
  const designed = card.state === 'ready' || Boolean(card.html)
  const reviewable =
    card.state === 'ready' || (card.state === 'draft' && designed)
  const index =
    card.state === 'sent'
      ? 4
      : card.state === 'scheduled'
        ? 3
        : designed
          ? 2
          : card.referenceDesign
            ? 1
            : 0
  const stage = stages[index]!
  const label =
    card.state === 'failed'
      ? 'Needs you'
      : (card.statusLabel ?? (card.state === 'working' ? 'Building' : stage))
  const { currency, revenue, orders } = card.results ?? {}
  const money =
    currency && /^[A-Z]{3}$/.test(currency) && revenue != null
      ? new Intl.NumberFormat('en', {
          style: 'currency',
          currency,
          maximumFractionDigits: Number.isInteger(revenue) ? 0 : undefined
        }).format(revenue)
      : ''
  const detail =
    card.state === 'sent'
      ? money
      : card.state === 'scheduled'
        ? card.time
        : reviewable
          ? 'approve it'
          : card.state === 'failed' && card.statusLabel
            ? card.statusLabel
            : null
  const next =
    card.state === 'sent'
      ? [
          money,
          orders == null
            ? ''
            : `${number.format(orders)} ${orders === 1 ? 'order' : 'orders'}`
        ]
          .filter(Boolean)
          .join(' · ') || stage
      : card.state === 'scheduled' && card.time
        ? `Sends ${card.time}`
        : reviewable
          ? 'Approve it'
          : [label, detail].filter(Boolean).join(' · ')
  return {
    index,
    stage,
    label,
    detail,
    next: card.removalPending ? 'Pulling back to delete' : next
  }
}

function CampaignPipeline({ active }: { active?: number }) {
  return (
    <span
      className="campaign-pipeline"
      aria-label={active === undefined ? undefined : `Stage: ${stages[active]}`}
      role={active === undefined ? undefined : 'img'}
    >
      {stages.map((stage, index) => (
        <span key={stage} className="campaign-pipeline-step">
          {index ? (
            <span
              className="campaign-pipeline-line"
              data-reached={active !== undefined && index <= active}
            />
          ) : null}
          {active === undefined ? (
            <span className="campaign-pipeline-label">{stage}</span>
          ) : (
            <span className="campaign-pipeline-stop" aria-hidden="true">
              <span
                data-reached={index <= active}
                data-active={index === active}
              />
            </span>
          )}
        </span>
      ))}
    </span>
  )
}

export function CampaignList({
  cards,
  holidays,
  day,
  clearDay,
  onSelect,
  onDelete
}: {
  cards: CampaignCard[]
  holidays: readonly { date: string; name: string }[]
  day: string | null
  clearDay: () => void
  onSelect: (card: CampaignCard) => void
  onDelete?: (card: CampaignCard) => void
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
        <div className="campaign-pipeline-scroll">
          <div className="campaign-list-columns" aria-hidden="true">
            <span>Date</span>
            <span>Campaign</span>
            <CampaignPipeline />
            <span>Next step</span>
          </div>
          <ul>
            {rows.map((card) => {
              const Icon = campaignIcon[card.channel]
              const holiday = holidays.find((entry) => entry.date === card.date)
              const stage = campaignStage(card)
              return (
                <li key={card.id} className="campaign-list-entry">
                  <button
                    className={`campaign-list-row state-${card.state}`}
                    type="button"
                    onClick={() => onSelect(card)}
                  >
                    <span className="campaign-list-date">
                      {card.date
                        ? dayLabel(card.date).replace(',', '')
                        : 'Unscheduled'}
                    </span>
                    <span className="campaign-list-campaign">
                      <Icon size={16} aria-hidden="true" />
                      <span className="sr-only">
                        {formatLabel[card.channel]}
                      </span>
                      <span>
                        <strong>{card.title}</strong>
                        {holiday ? (
                          <span className="campaign-list-holiday">
                            {holiday.name}
                          </span>
                        ) : null}
                      </span>
                    </span>
                    <CampaignPipeline active={stage.index} />
                    <span className="campaign-list-status">{stage.next}</span>
                    <ChevronRight size={16} aria-hidden="true" />
                  </button>
                  {onDelete && card.state !== 'sent' && card.removal ? (
                    <button
                      type="button"
                      className="campaign-list-delete"
                      aria-label={`${card.removalPending ? 'Check deletion of' : 'Delete'} ${card.title}`}
                      onClick={() => onDelete(card)}
                    >
                      <Trash2 size={15} aria-hidden="true" />
                    </button>
                  ) : null}
                </li>
              )
            })}
          </ul>
        </div>
      ) : (
        <p className="campaign-table-empty">
          {day ? 'No campaigns on this day.' : 'No dated campaigns this month.'}
        </p>
      )}
    </section>
  )
}

const percent = new Intl.NumberFormat('en', {
  style: 'percent',
  maximumFractionDigits: 1
})

export function SentCampaignDetails({
  card,
  linkToFullResults = true
}: {
  card: CampaignCard
  linkToFullResults?: boolean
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
      {providerId && linkToFullResults ? (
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
