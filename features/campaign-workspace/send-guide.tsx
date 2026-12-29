'use client'
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import type { Route } from 'next'
import { ArrowRight } from 'lucide-react'
import { klaviyoMissing } from '@/features/needs/missing'
import { needDefinitions } from '@/features/needs/registry'
import { formatLabel } from './contracts'
import {
  messageLimit,
  messageQuestion,
  sendMissing,
  sendTopics,
  topicOf,
  usableAnswers,
  type SendAnswers
} from './send-brief'
import { setupCall } from './setup-client'
import { setupNeedOf } from './setup-contract'
import { setupProducts, type SetupProduct } from './setup-defaults'

type Options = {
  timezone: string
  products: SetupProduct[]
  audiences: { id: string; label: string }[]
  offers: { code: string; percent: number; expiresAt?: string | null }[]
  offersUnread?: boolean
}
const productsShown = 6

/**
 * CAMP-SEND-001, step 1 of "Send an email": the owner's own answers. Reads
 * the store's products, codes and audiences; saves nothing and calls no AI.
 */
export function SendGuide({
  answers: given,
  today,
  asked,
  change,
  next,
  restart
}: {
  answers: SendAnswers
  today: string
  /** The Klaviyo segment he came from. */
  asked?: string
  change: (patch: Partial<SendAnswers>) => void
  next: (answers: SendAnswers, products: SetupProduct[]) => void
  /** Clears every answer. Left out when there is nothing to clear. */
  restart?: () => void
}) {
  const [options, setOptions] = useState<Options | null>(null)
  const [error, setError] = useState<{
    message: string
    fix?: { href: Route; label: string }
  } | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [search, setSearch] = useState('')
  useEffect(() => {
    let live = true
    setupCall<{ options: Options }>({ op: 'options' }).then(
      (read) => {
        if (live) setOptions(read.options)
      },
      (e: unknown) => {
        if (!live) return
        const fix = setupNeedOf(e) === 'klaviyo' ? klaviyoMissing().fix : null
        setError({
          message:
            e instanceof Error ? e.message : 'Your store could not be read.',
          ...(fix ? { fix } : {})
        })
      }
    )
    return () => {
      live = false
    }
  }, [attempt])

  // A fix opens in its own tab, so his answers stay. Read again on return.
  const away = useRef(false)
  useEffect(() => {
    const back = () => {
      if (!away.current) return
      away.current = false
      setError(null)
      setAttempt((n) => n + 1)
    }
    window.addEventListener('focus', back)
    return () => window.removeEventListener('focus', back)
  }, [])
  const fixLink = (href: string, label: string) => (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      onClick={() => {
        away.current = true
      }}
    >
      {label}
    </a>
  )

  const products = [...setupProducts(options?.products ?? [])].sort(
    (a, b) => (b.unitsSold90d ?? 0) - (a.unitsSold90d ?? 0)
  )
  const offers = (options?.offers ?? []).filter(
    ({ expiresAt }) =>
      !expiresAt || !given.date || expiresAt.slice(0, 10) >= given.date
  )
  const answers = options
    ? usableAnswers(given, {
        products,
        audiences: options.audiences,
        offers
      })
    : given
  const topic = topicOf(answers)
  const missing = sendMissing(answers)
  const message = messageQuestion(answers)
  const found = products.filter(({ title }) =>
    title.toLowerCase().includes(search.trim().toLowerCase())
  )
  const shown = [
    ...products.filter(({ id }) => answers.productIds.includes(id)),
    ...found
      .filter(({ id }) => !answers.productIds.includes(id))
      .slice(0, productsShown)
  ]
  return (
    <form
      className="campaign-send-guide"
      aria-label="Describe your email"
      onSubmit={(event) => {
        event.preventDefault()
        if (options && !missing.length) next(answers, products)
      }}
    >
      <Question label="What is this email for?">
        {sendTopics.map(({ id, label }) => (
          <Choice
            key={id}
            on={answers.topic === id}
            choose={() => change({ topic: id })}
          >
            {label}
          </Choice>
        ))}
      </Question>
      {error ? (
        <p role="alert" className="campaign-modal-error">
          {error.message}{' '}
          {error.fix ? (
            fixLink(error.fix.href, `${error.fix.label} Klaviyo`)
          ) : (
            <button
              type="button"
              className="campaign-text-button"
              onClick={() => {
                setError(null)
                setAttempt((n) => n + 1)
              }}
            >
              Try again
            </button>
          )}
        </p>
      ) : topic && !options ? (
        <p role="status">Reading your products and codes…</p>
      ) : topic && options ? (
        <>
          <Question label={topic.products} hint="Up to 3">
            {products.length > productsShown ? (
              <input
                type="search"
                className="campaign-input"
                aria-label="Search products"
                placeholder="Search products"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') event.preventDefault()
                }}
              />
            ) : null}
            {shown.map(({ id, title }) => {
              const on = answers.productIds.includes(id)
              return (
                <Choice
                  key={id}
                  on={on}
                  disabled={!on && answers.productIds.length >= 3}
                  choose={() =>
                    change({
                      productIds: on
                        ? answers.productIds.filter((x) => x !== id)
                        : [...answers.productIds, id]
                    })
                  }
                >
                  {title}
                </Choice>
              )
            })}
            {!products.length ? (
              <span>
                GROS has no product ready to show yet.{' '}
                {fixLink(needDefinitions.product.fix!.href, 'See products')}
              </span>
            ) : !found.length ? (
              <span>No matching products</span>
            ) : null}
          </Question>
          <Question label="Which offer?">
            {offers.map(({ code, percent }) => (
              <Choice
                key={code}
                on={answers.offer === code}
                choose={() => change({ offer: code })}
              >
                {percent}% off · {code}
              </Choice>
            ))}
            <Choice
              on={answers.offer === null}
              choose={() => change({ offer: null })}
            >
              No code
            </Choice>
            {options.offersUnread ? (
              <span role="alert">Your codes could not be read just now.</span>
            ) : !offers.length ? (
              fixLink(needDefinitions.codes.fix!.href, 'Add a code')
            ) : null}
          </Question>
          <label className="campaign-send-question">
            <strong>{message.label}</strong>
            <textarea
              className="campaign-input"
              rows={2}
              maxLength={messageLimit}
              value={answers.message}
              onChange={(event) => change({ message: event.target.value })}
            />
          </label>
          <div className="campaign-send-pair">
            <label className="campaign-send-question">
              <strong>Who gets it?</strong>
              <select
                className="campaign-input"
                value={answers.audience}
                onChange={(event) => change({ audience: event.target.value })}
              >
                <option value="">Choose an audience</option>
                {options.audiences.map(({ id, label }) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
              </select>
              {asked && given.audience && !answers.audience ? (
                <span role="alert">
                  “{asked}” can’t be used here. GROS sends to engaged audiences
                  only.
                </span>
              ) : null}
              {!options.audiences.length ? (
                <span>
                  No engaged audience yet.{' '}
                  {fixLink('/audiences?tab=segments', 'Check your audiences')}
                </span>
              ) : null}
            </label>
            <div className="campaign-send-question">
              <strong>When?</strong>
              <div className="campaign-compact-date">
                <input
                  type="date"
                  className="campaign-input"
                  aria-label="Date"
                  min={today}
                  value={answers.date ?? ''}
                  onChange={(event) => change({ date: event.target.value })}
                />
                <input
                  type="time"
                  className="campaign-input"
                  aria-label={`Time · ${options.timezone}`}
                  value={answers.time}
                  onChange={(event) => change({ time: event.target.value })}
                />
              </div>
            </div>
          </div>
          <Question label="Format">
            {(['email_design', 'email_text'] as const).map((channel) => (
              <Choice
                key={channel}
                on={answers.channel === channel}
                choose={() => change({ channel })}
              >
                {formatLabel[channel]}
              </Choice>
            ))}
          </Question>
        </>
      ) : null}
      <footer className="campaign-modal-footer campaign-send-footer">
        {restart ? (
          <button
            type="button"
            className="campaign-text-button"
            onClick={() => {
              setSearch('')
              restart()
            }}
          >
            Start over
          </button>
        ) : null}
        <span role="status">
          {topic && options && missing.length
            ? `Still needed: ${missing.join(', ')}`
            : ''}
        </span>
        <button
          type="submit"
          className="campaign-button"
          disabled={!options || missing.length > 0}
        >
          {answers.channel === 'email_text'
            ? 'Check the email'
            : 'Pick a design'}{' '}
          <ArrowRight size={18} aria-hidden="true" />
        </button>
      </footer>
    </form>
  )
}

function Question({
  label,
  hint,
  children
}: {
  label: string
  hint?: string
  children: ReactNode
}) {
  const id = useId()
  return (
    <div className="campaign-send-question" role="group" aria-labelledby={id}>
      <div>
        <strong id={id}>{label}</strong>
        {hint ? <span> {hint}</span> : null}
      </div>
      <div className="campaign-conversation-ideas">{children}</div>
    </div>
  )
}

function Choice({
  on,
  disabled,
  choose,
  children
}: {
  on: boolean
  disabled?: boolean
  choose: () => void
  children: ReactNode
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      disabled={disabled}
      onClick={choose}
    >
      {children}
    </button>
  )
}
