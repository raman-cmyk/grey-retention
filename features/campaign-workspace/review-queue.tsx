'use client'

import { useState, useSyncExternalStore } from 'react'
import type { Route } from 'next'
import { ArrowRight, Check, X } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { NavigationLink as Link } from '@/components/gros/navigation-link'
import { ReferenceCampaignModal } from '@/features/email-replica/campaign-modal'
import type { CampaignCard } from './contracts'
import { BuildDeliveryControl } from './delivery-controls'
import { CampaignPreview } from './preview'

function reviewKey(card: CampaignCard) {
  return JSON.stringify([
    card.id,
    card.date,
    card.time,
    card.subject,
    card.previewText
  ])
}

function displayDate(card: CampaignCard) {
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC'
  }).format(new Date(`${card.date}T12:00:00Z`))
}

const emptyReviews = '[]'

function subscribeToReviews(notify: () => void) {
  window.addEventListener('storage', notify)
  return () => window.removeEventListener('storage', notify)
}

function storedReviews(key: string) {
  try {
    const raw = localStorage.getItem(key) ?? emptyReviews
    const parsed: unknown = JSON.parse(raw)
    return Array.isArray(parsed) &&
      parsed.every((entry) => typeof entry === 'string')
      ? raw
      : emptyReviews
  } catch {
    return emptyReviews
  }
}

export function CampaignReviewQueue({
  cards,
  owner,
  back,
  storageKey,
  timezone,
  error
}: {
  cards: CampaignCard[]
  owner: boolean
  back: Route
  storageKey: string
  timezone: string
  error: string | null
}) {
  const router = useRouter()
  const [active, setActive] = useState<string | undefined>()
  const [reviewed, setReviewed] = useState<string[]>([])
  const prior = JSON.parse(
    useSyncExternalStore(
      subscribeToReviews,
      () => storedReviews(storageKey),
      () => emptyReviews
    )
  ) as string[]
  const [delivery, setDelivery] = useState(false)
  const card =
    cards.find((entry) => entry.id === active) ??
    cards.find(
      (entry) =>
        !reviewed.includes(reviewKey(entry)) &&
        !prior.includes(reviewKey(entry))
    ) ??
    cards[0]
  const index = cards.findIndex((entry) => entry.id === card?.id)
  const done = (entry: CampaignCard) =>
    reviewed.includes(reviewKey(entry)) || prior.includes(reviewKey(entry))
  const count = cards.filter(done).length

  function markReviewed() {
    if (!card) return
    const next = [...new Set([...prior, ...reviewed, reviewKey(card)])]
    setReviewed(next)
    try {
      localStorage.setItem(storageKey, JSON.stringify(next.slice(-200)))
    } catch {
      // Keep the review in this session if browser storage is unavailable.
    }
    const upcoming =
      cards.slice(index + 1).find((entry) => !done(entry)) ??
      cards.slice(0, index).find((entry) => !done(entry))
    setActive(upcoming?.id ?? card.id)
  }

  return (
    <section
      className="campaign-review"
      aria-labelledby="campaign-review-title"
      onKeyDown={(event) => {
        if (
          !card ||
          delivery ||
          event.altKey ||
          event.ctrlKey ||
          event.metaKey ||
          event.target instanceof HTMLInputElement ||
          event.target instanceof HTMLTextAreaElement
        )
          return
        if (
          event.key.toLowerCase() === 'a' &&
          count < cards.length &&
          !event.repeat
        )
          markReviewed()
        else if (event.key.toLowerCase() === 'c')
          router.push(card.href as Route)
        else if (event.key.toLowerCase() === 'x' && owner) setDelivery(true)
        else if (event.key === 'ArrowRight')
          setActive(cards[index + 1]?.id ?? card.id)
        else return
        event.preventDefault()
      }}
    >
      <header className="campaign-review-heading">
        <div>
          <h1 id="campaign-review-title">Review</h1>
          <p>Review upcoming scheduled campaigns before they send.</p>
        </div>
        <Link href={back} className="campaign-shelf-link">
          Back to calendar
        </Link>
      </header>
      {error ? <p role="alert">{error}</p> : null}
      {card ? (
        <div className="campaign-review-body">
          <aside className="campaign-review-calendar" aria-label="Up next">
            <div className="campaign-follow-label">
              <h2>Up next</h2>
              <span role="status">
                {count} of {cards.length} checked
              </span>
            </div>
            <ul>
              {cards.map((entry) => (
                <li key={entry.id}>
                  <button
                    type="button"
                    aria-current={entry.id === card.id ? 'true' : undefined}
                    onClick={() => {
                      setActive(entry.id)
                      setDelivery(false)
                    }}
                  >
                    <span>
                      <strong>{entry.title}</strong>
                      <small>
                        {displayDate(entry)}
                        {entry.time ? ` · ${entry.time}` : ''}
                      </small>
                    </span>
                    {done(entry) ? (
                      <Check size={18} aria-label="Reviewed" />
                    ) : null}
                  </button>
                </li>
              ))}
            </ul>
          </aside>
          <article
            className="campaign-review-focus"
            aria-label="Selected campaign"
          >
            <header>
              <p>
                {index + 1} of {cards.length} · sends {displayDate(card)}
                {card.time ? ` · ${card.time}` : ''}
              </p>
              <h2>{card.title}</h2>
            </header>
            <div className="campaign-review-email">
              <CampaignPreview
                title={card.title}
                channel={card.channel}
                html={card.html}
                text={card.text}
                scheduled
              />
              <div>
                <h3>Campaign details</h3>
                <dl>
                  {card.subject ? (
                    <div>
                      <dt>Subject</dt>
                      <dd>{card.subject}</dd>
                    </div>
                  ) : null}
                  {card.audienceLabel ? (
                    <div>
                      <dt>Who</dt>
                      <dd>{card.audienceLabel}</dd>
                    </div>
                  ) : null}
                  {card.previewText ? (
                    <div>
                      <dt>Preview text</dt>
                      <dd>{card.previewText}</dd>
                    </div>
                  ) : null}
                  <div>
                    <dt>Timezone</dt>
                    <dd>{timezone}</dd>
                  </div>
                </dl>
                <Link
                  className="campaign-text-button"
                  href={card.href as Route}
                >
                  Open campaign <ArrowRight size={16} />
                </Link>
              </div>
            </div>
            {delivery && owner && !card.referenceCampaign ? (
              <div className="campaign-review-delivery">
                <button
                  type="button"
                  className="campaign-icon-button"
                  aria-label="Close delivery controls"
                  onClick={() => setDelivery(false)}
                >
                  <X size={18} />
                </button>
                {card.href.startsWith('/plan/email/') ? (
                  <BuildDeliveryControl key={card.id} build={card.id} />
                ) : (
                  <p>Open the campaign in Klaviyo to change its schedule.</p>
                )}
              </div>
            ) : null}
            <footer className="campaign-follow-actions">
              {owner ? (
                <button
                  className="campaign-text-button"
                  type="button"
                  onClick={() => setDelivery(true)}
                >
                  Don’t send
                </button>
              ) : null}
              <button
                className="campaign-button"
                type="button"
                disabled={count === cards.length}
                onClick={markReviewed}
              >
                Looks good · next
              </button>
            </footer>
          </article>
        </div>
      ) : (
        <p>No upcoming scheduled campaigns.</p>
      )}
      {delivery && owner && card?.referenceCampaign ? (
        <ReferenceCampaignModal
          campaignId={card.referenceCampaign}
          appearance="campaigns"
          onClose={() => {
            setDelivery(false)
            router.refresh()
          }}
        />
      ) : null}
    </section>
  )
}
