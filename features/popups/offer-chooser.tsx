'use client'

import { useId, useRef, type KeyboardEvent } from 'react'
import { ButtonLink } from '@/components/gros/button'
import { cn } from '@/lib/utils'
import type { ShopperOffer } from '@/features/offers/plan'
import { offersHref } from './autosetup'
import { offerCode, offerLabel, type PopupOffer } from './content'
import {
  codeOffer,
  offerIdOf,
  shopperOffer,
  type NewVisitor
} from './offer-pick'

/**
 * POP-001: the owner picks the popup's offer from small cards, one per
 * offer the store may give now (codes within the biggest discount, other
 * offers within the cost limit) and one for none. The one new visitors get
 * is marked (POP-OFFER-202): choosing it lets the popup follow it, choosing
 * another keeps that one for this popup. The cards are one radio group: Tab
 * reaches the chosen card, the arrow keys move and choose, Space or Enter
 * chooses. The server reads the saved offer again, never the browser's.
 */

export type OfferChoice = {
  id: string
  code: string
  percent: number
  /** When it stops working, ISO; null when it has no end date. */
  expiresAt: string | null
}

const noOffer = 'none'

/** "Ends 31 Jan", with the year only when it is not this year. */
export function endsWords(iso: string, now: Date = new Date()): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const sameYear = d.getFullYear() === now.getFullYear()
  return `Ends ${d.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    ...(sameYear ? {} : { year: 'numeric' })
  })}`
}

export function OfferChooser({
  codes,
  offers = [],
  newVisitor = { state: 'unset' },
  value,
  onChange,
  disabled = false
}: {
  codes: OfferChoice[]
  offers?: ShopperOffer[]
  newVisitor?: NewVisitor
  value: PopupOffer
  onChange: (offer: PopupOffer) => void
  disabled?: boolean
}) {
  const groupId = useId()
  const buttons = useRef<(HTMLButtonElement | null)[]>([])
  const options: { key: string; offer: PopupOffer; ends?: string }[] = [
    ...codes.map((c) => ({
      key: c.id,
      offer: codeOffer(c),
      ends: c.expiresAt ? endsWords(c.expiresAt) : ''
    })),
    ...offers.map((o) => ({ key: o.id, offer: shopperOffer(o) })),
    { key: noOffer, offer: { mode: 'none' as const } }
  ]
  const chosenKey = offerIdOf(value) ?? noOffer
  const pickKey =
    newVisitor.state === 'offer'
      ? offerIdOf(newVisitor.offer)
      : newVisitor.state === 'none'
        ? noOffer
        : null
  // A saved code that is no longer approved matches no card: the first
  // card is then the one Tab reaches.
  const chosenIndex = Math.max(
    0,
    options.findIndex((o) => o.key === chosenKey)
  )

  const choose = (index: number) => {
    const option = options[index]
    if (!option || disabled) return
    onChange(
      option.key === pickKey ? option.offer : { ...option.offer, picked: true }
    )
    buttons.current[index]?.focus()
  }
  const onKey = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const last = options.length - 1
    const moves: Record<string, number> = {
      ArrowRight: index === last ? 0 : index + 1,
      ArrowDown: index === last ? 0 : index + 1,
      ArrowLeft: index === 0 ? last : index - 1,
      ArrowUp: index === 0 ? last : index - 1,
      Home: 0,
      End: last
    }
    const next = moves[event.key]
    if (next !== undefined) {
      event.preventDefault()
      choose(next)
    } else if (event.key === ' ' || event.key === 'Enter') {
      event.preventDefault()
      choose(index)
    }
  }

  return (
    <div
      className="flex flex-col gap-[var(--space-2)]"
      data-popup-field="offer"
    >
      <p id={`${groupId}-label`} className="gros-field-label text-[var(--ink)]">
        Offer
      </p>
      <div
        role="radiogroup"
        aria-labelledby={`${groupId}-label`}
        className="flex flex-wrap gap-[var(--space-2)]"
      >
        {options.map((option, index) => {
          const chosen = index === chosenIndex && option.key === chosenKey
          const label = offerLabel(option.offer) ?? 'No offer'
          const code = offerCode(option.offer)
          const under =
            option.key === noOffer ? 'Sign-up only' : (code ?? 'No code needed')
          const spoken = [
            option.offer.mode === 'code'
              ? `${option.offer.percent} percent off with code ${code}`
              : code
                ? `${label} with code ${code}`
                : `${label}, ${under.toLowerCase()}`,
            option.ends ? option.ends.toLowerCase() : null,
            option.key === pickKey ? 'what new visitors get' : null
          ]
            .filter(Boolean)
            .join(', ')
          return (
            <button
              key={option.key}
              ref={(el) => {
                buttons.current[index] = el
              }}
              type="button"
              role="radio"
              aria-checked={chosen}
              aria-label={spoken}
              tabIndex={index === chosenIndex ? 0 : -1}
              disabled={disabled}
              onClick={() => choose(index)}
              onKeyDown={(e) => onKey(e, index)}
              className={cn(
                'flex min-w-0 cursor-pointer flex-col items-start rounded-[var(--radius-sm)] border-2 bg-[var(--mist)] px-[var(--space-3)] py-[var(--space-2)] text-left outline-offset-2 focus-visible:outline focus-visible:outline-3 focus-visible:outline-[var(--forest)] disabled:cursor-not-allowed disabled:opacity-40',
                chosen
                  ? 'border-[var(--forest)] bg-[var(--white)]'
                  : 'border-transparent'
              )}
            >
              <span className="type-body-strong" aria-hidden>
                {label}
              </span>
              <span
                className={cn(
                  'type-caption text-[var(--stone)]',
                  code && 'font-mono'
                )}
                aria-hidden
              >
                {under}
              </span>
              {option.key === pickKey ? (
                <span
                  className="type-caption mt-[var(--space-1)] rounded-full bg-[var(--lime)] px-[var(--space-2)] text-[var(--forest)]"
                  aria-hidden
                >
                  New visitors
                </span>
              ) : null}
            </button>
          )
        })}
      </div>
      {pickKey ? (
        <p className="type-caption text-[var(--stone)]">
          Any other offer goes to everyone who sees this popup.
        </p>
      ) : null}
      <ButtonLink
        href={offersHref}
        label={options.length > 1 ? 'Change your offers' : 'Add an offer'}
        kind="quiet"
        size="row"
        className="self-start"
      />
    </div>
  )
}
