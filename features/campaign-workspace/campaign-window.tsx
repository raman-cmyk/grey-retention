'use client'

import type { ReactNode } from 'react'
import { X } from 'lucide-react'
import { CampaignDesign } from './campaign-design'
import { CampaignProgress, SentCampaignDetails } from './campaign-list'
import type { CampaignCard } from './contracts'
import { whenLabel } from './when-label'

function status(card: CampaignCard) {
  const when = card.date ? whenLabel(card.date, card.time) : null
  if (card.state === 'sent') return when ? `Sent ${when}` : 'Sent'
  if (card.state === 'scheduled')
    return [
      card.statusLabel ??
        (card.klaviyoCampaignId ? 'Scheduled in Klaviyo' : 'Scheduled'),
      when
    ]
      .filter(Boolean)
      .join(' · ')
  return [card.statusLabel, when].filter(Boolean).join(' · ')
}

/**
 * One campaign, opened from the calendar or the list: its email on the
 * left, what it says and how it did on the right. Only the two sides
 * scroll, so the title and the buttons are always in view.
 */
export function CampaignWindow({
  card,
  close,
  controls,
  actions
}: {
  card: CampaignCard
  close: () => void
  controls?: ReactNode
  actions: ReactNode
}) {
  const line = status(card)
  return (
    <div className="campaign-window">
      <section
        className="campaign-window-design"
        aria-label={card.channel === 'sms' ? 'Message' : 'Email'}
      >
        <CampaignDesign card={card} />
      </section>
      <div className="campaign-window-side">
        <header className="campaign-window-header">
          <div>
            <h2 id="campaign-preview-title">{card.title}</h2>
            {line ? <p>{line}</p> : null}
          </div>
          <button
            type="button"
            className="campaign-icon-button"
            aria-label="Close campaign preview"
            onClick={close}
          >
            <X size={22} />
          </button>
        </header>
        <div className="campaign-window-body">
          {card.state === 'sent' ? <SentCampaignDetails card={card} /> : null}
          {card.subject ||
          card.previewText ||
          card.audienceLabel ||
          (card.brief && card.brief !== card.title) ? (
            <dl className="campaign-window-facts">
              {card.brief && card.brief !== card.title ? (
                <div>
                  <dt>About</dt>
                  <dd>{card.brief}</dd>
                </div>
              ) : null}
              {card.subject ? (
                <div>
                  <dt>Subject</dt>
                  <dd>{card.subject}</dd>
                </div>
              ) : null}
              {card.previewText ? (
                <div>
                  <dt>Preview text</dt>
                  <dd>{card.previewText}</dd>
                </div>
              ) : null}
              {card.audienceLabel ? (
                <div>
                  <dt>{card.state === 'sent' ? 'Sent to' : 'Goes to'}</dt>
                  <dd>{card.audienceLabel}</dd>
                </div>
              ) : null}
            </dl>
          ) : null}
          {controls}
          {card.state === 'sent' ? null : <CampaignProgress card={card} />}
        </div>
        <footer className="campaign-window-actions">{actions}</footer>
      </div>
    </div>
  )
}
