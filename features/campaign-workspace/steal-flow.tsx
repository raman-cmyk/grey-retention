'use client'
import { campaignAudienceOptions } from '@/features/segments/audience-proposal'

import { usePressed } from '@/components/ui/use-pressed'
import { useState, type ReactNode } from 'react'
import type { Route } from 'next'
import { ArrowUpRight, Check } from 'lucide-react'
import { NavigationLink as Link } from '@/components/gros/navigation-link'
import { CreditNote } from '@/features/credits/note'
import { SegmentSelect } from '@/features/segments/segment-select'
import type { MadeSegment } from '@/features/segments/service'
import { runStealSkill, stealClaudeUrl } from '@/features/client-design/skill'
import { CampaignPreview } from './preview'
import { referenceBrief, type SetupProduct } from './setup-defaults'
import { needsProduct, type SetupInput } from './setup-contract'

export function StealSteps({
  stage,
  journey = 'steal',
  text = false
}: {
  stage: number
  journey?: 'steal' | 'send'
  /** A text email has no design to pick. */
  text?: boolean
}) {
  const labels =
    journey === 'send'
      ? text
        ? ['Describe', 'Check', 'Build', 'Approve']
        : ['Describe', 'Pick a design', 'Check', 'Build', 'Approve']
      : ['Pick an email', 'Check', 'Build', 'Approve']
  return (
    <ol
      className="campaign-steal-steps"
      aria-label={
        journey === 'send' ? 'Send an email progress' : 'Steal design progress'
      }
    >
      {labels.map((label, index) => (
        <li
          key={label}
          aria-current={stage === index + 1 ? 'step' : undefined}
          data-completed={stage > index + 1}
        >
          <span className="campaign-steal-step-icon" aria-hidden="true">
            {stage > index + 1 ? <Check size={12} /> : index + 1}
          </span>
          {label}
        </li>
      ))}
    </ol>
  )
}

export function StealCheck({
  input,
  journey = 'steal',
  products,
  options,
  reference,
  change,
  onBack,
  chat,
  disabled,
  busy = false,
  occurrence,
  missingProduct,
  build,
  onMade,
  steps = true
}: {
  /** False inside a window that shows the steps itself. */
  steps?: boolean
  input: SetupInput
  journey?: 'steal' | 'send'
  products: SetupProduct[]
  options: {
    timezone: string
    audiences: { id: string; label: string }[]
    offers: { code: string; percent: number }[]
  }
  reference: { subject: string | null; html?: string | null } | undefined
  change: (patch: Partial<SetupInput>) => void
  onBack?: () => void
  chat?: ReactNode
  disabled: boolean
  /** The email he asked for is being saved: the pressed button shows it. */
  busy?: boolean
  occurrence: boolean
  /** GROS has no product to show: the buttons say what to do instead. */
  missingProduct?: () => void
  build: (intent: 'scheduled' | 'now') => void
  /** A segment he described here joins the window's list. */
  onMade: (segment: MadeSegment) => void
}) {
  const [search, setSearch] = useState('')
  const working = usePressed(busy)
  const selected = products.filter(({ id }) => input.productIds.includes(id))
  /** GROS-ASK-005: an email in his own words may show none. */
  const noProduct = !selected.length && !needsProduct(input)
  const title = reference?.subject ?? 'Selected email'
  const canBuild =
    !!reference &&
    (input.productIds.length > 0 || !needsProduct(input)) &&
    !!input.audience &&
    (!occurrence || !!input.occurrence)
  return (
    <div className="campaign-steal-check">
      {steps ? (
        <StealSteps stage={journey === 'send' ? 3 : 2} journey={journey} />
      ) : null}
      <fieldset disabled={disabled} className="campaign-steal-check-body">
        <div className="campaign-steal-check-previews">
          <section aria-label="Their design">
            <header>
              <strong>
                {journey === 'send' ? 'Chosen design' : 'Their design'}
              </strong>
              {onBack ? (
                <button
                  type="button"
                  className="campaign-text-button"
                  onClick={onBack}
                >
                  Change
                </button>
              ) : null}
            </header>
            {reference ? (
              <CampaignPreview
                title={title}
                channel="email_design"
                html={reference.html ?? null}
                text={null}
              />
            ) : (
              <p role="alert">
                This email is unavailable. Choose another design.
              </p>
            )}
          </section>
          <section aria-label="Your email">
            <header>
              <strong>Your email</strong>
              <span>Not built yet</span>
            </header>
            <div className="campaign-steal-empty">
              <div className="campaign-steal-empty-layout" aria-hidden="true">
                <span />
                <span />
                <span />
                <span />
                <span />
              </div>
              <div>
                <strong>Yet to be built</strong>
                <p>
                  {noProduct
                    ? 'Claude uses this layout with your words and colors.'
                    : 'Claude uses this layout with your words, products and colors.'}
                </p>
              </div>
            </div>
          </section>
        </div>
        <div className="campaign-steal-check-options">
          <label className="campaign-steal-brief">
            <strong>Brief</strong>
            <textarea
              aria-label="Brief"
              rows={3}
              maxLength={300}
              value={input.brief === referenceBrief ? '' : input.brief}
              placeholder={
                noProduct
                  ? `Adapt “${title}” for your brand.`
                  : `Adapt “${title}” for your brand with ${selected.map(({ title: name }) => name).join(', ') || 'your selected products'}.`
              }
              onChange={(event) =>
                change({ brief: event.target.value || referenceBrief })
              }
            />
          </label>
          <details className="campaign-steal-products">
            <summary>
              <strong>Product</strong>{' '}
              <span>
                {selected.map(({ title: name }) => name).join(', ') ||
                  (noProduct ? 'None' : 'Choose up to 3 products')}
              </span>
            </summary>
            <input
              type="search"
              aria-label="Search products"
              placeholder="Search products"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
            {products
              .filter(({ title: name }) =>
                name.toLowerCase().includes(search.trim().toLowerCase())
              )
              .map((product) => (
                <label key={product.id}>
                  <input
                    type="checkbox"
                    checked={input.productIds.includes(product.id)}
                    disabled={
                      !input.productIds.includes(product.id) &&
                      input.productIds.length >= 3
                    }
                    onChange={(event) =>
                      change({
                        productIds: event.target.checked
                          ? [...input.productIds, product.id]
                          : input.productIds.filter((id) => id !== product.id)
                      })
                    }
                  />{' '}
                  {product.title}
                </label>
              ))}
          </details>
          <label>
            <strong>Offer</strong>
            <select
              value={
                input.offerCode ??
                (journey === 'steal' && !input.referenceOffer
                  ? '$reference'
                  : '')
              }
              onChange={(event) => {
                const value = event.target.value
                change({
                  offerCode: value === '$reference' ? null : value || null,
                  referenceOffer:
                    journey === 'steal' && value === '' ? 'none' : undefined
                })
              }}
            >
              {journey === 'steal' ? (
                <option value="$reference">
                  Match the reference with an approved offer
                </option>
              ) : null}
              <option value="">No offer</option>
              {options.offers.map(({ code, percent }) => (
                <option key={code} value={code}>
                  {percent}% off · {code}
                </option>
              ))}
            </select>
          </label>
          <div className="campaign-steal-who">
            <strong>Who</strong>
            <SegmentSelect
              propose
              label="Who"
              segments={campaignAudienceOptions(options.audiences, input)}
              value={input.audience}
              empty="Choose an engaged audience"
              choose={(audience, audienceProposal) =>
                change({ audience, audienceProposal })
              }
              onMade={onMade}
            />
          </div>
          <div className="campaign-steal-date">
            <strong>When</strong>
            <input
              aria-label="Date"
              type="date"
              value={input.date}
              onChange={(event) =>
                change({ date: event.target.value, occurrence: undefined })
              }
            />
            <input
              aria-label={`Time · ${options.timezone}`}
              type="time"
              value={input.time}
              onChange={(event) =>
                change({ time: event.target.value, occurrence: undefined })
              }
            />
          </div>
          {occurrence ? (
            <label>
              <strong>Clock change</strong>
              <select
                value={input.occurrence ?? ''}
                onChange={(event) =>
                  change({
                    occurrence: (event.target.value ||
                      undefined) as SetupInput['occurrence']
                  })
                }
              >
                <option value="">Choose which time</option>
                <option value="earlier">First occurrence</option>
                <option value="later">Second occurrence</option>
              </select>
            </label>
          ) : null}
          {chat ? (
            <div className="campaign-steal-edit-chat">
              <h3>Want to change anything about the brief?</h3>
              <section aria-label="Talk to GROS">{chat}</section>
            </div>
          ) : null}
        </div>
      </fieldset>
      <footer className="campaign-steal-actions">
        <span>
          <CreditNote emails={1}>
            {noProduct
              ? 'Happy with the brief and timing?'
              : 'Happy with the brief, product and timing?'}
          </CreditNote>
        </span>
        <button
          className="campaign-button secondary"
          type="button"
          disabled={disabled || (!canBuild && !missingProduct)}
          {...working('scheduled')}
          onClick={() => (missingProduct ?? build)('scheduled')}
        >
          Keep it on schedule
        </button>
        <button
          className="campaign-button"
          type="button"
          disabled={disabled || (!canBuild && !missingProduct)}
          {...working('now')}
          onClick={() => (missingProduct ?? build)('now')}
        >
          Design it right now
        </button>
      </footer>
    </div>
  )
}

export function StealHandoff({
  id,
  immediate,
  standalone = false,
  journey = 'steal',
  steps = true,
  track
}: {
  steps?: boolean
  id: string
  immediate: boolean
  standalone?: boolean
  journey?: 'steal' | 'send'
  track?: () => void
}) {
  const [notice, setNotice] = useState('')
  return (
    <section className="campaign-steal-handoff" aria-label="Claude handoff">
      {standalone ? (
        <div className="campaign-claude-opening-note">
          <span>
            <ArrowUpRight size={20} aria-hidden="true" />
          </span>
          <p>
            Claude opened in a new tab. Press Send there to start the design.
            You can track its progress here.
          </p>
        </div>
      ) : (
        <>
          {steps ? (
            <StealSteps stage={journey === 'send' ? 4 : 3} journey={journey} />
          ) : null}
          <h3>
            {immediate
              ? 'Claude is opening'
              : 'Waiting for your Claude design task'}
          </h3>
          <p>
            {immediate
              ? 'Press Send in Claude to start this job. GROS tracks the build here.'
              : 'Your brief is queued for your connected Claude design task. GROS tracks the build here.'}
          </p>
        </>
      )}
      <div className="campaign-steal-actions">
        <a
          className="campaign-button secondary"
          href={stealClaudeUrl(id)}
          target="_blank"
          rel="noreferrer"
        >
          {immediate ? 'Open again' : 'Open in Claude'}
        </a>
        <button
          className="campaign-text-button"
          type="button"
          onClick={() =>
            void navigator.clipboard.writeText(runStealSkill(id)).then(
              () => setNotice('Message copied'),
              () => setNotice('Use Open in Claude to load the message.')
            )
          }
        >
          Copy message
        </button>
        {track ? (
          <button className="campaign-button" type="button" onClick={track}>
            {immediate ? 'Got it' : 'Track design'}
          </button>
        ) : (
          <Link
            className="campaign-button"
            href={`/campaign-design/${id}` as Route}
          >
            {immediate ? 'Got it' : 'Track design'}
          </Link>
        )}
      </div>
      {notice ? <p role="status">{notice}</p> : null}
    </section>
  )
}
