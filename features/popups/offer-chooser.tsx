'use client'

import { useId, useRef, type KeyboardEvent } from 'react'
import { ButtonLink } from '@/components/gros/button'
import { cn } from '@/lib/utils'
import type { PopupOffer } from './content'

/**
 * POP-001: the owner picks the popup's offer from small cards, one per
 * approved code (active, unexpired, within the max discount) and one for
 * no discount. The cards are one radio group: Tab reaches the chosen card,
 * the arrow keys move and choose, Space or Enter chooses. The code and
 * percent shown here are the saved code's; the server reads them again
 * from the code on save, never from the browser.
 */

export type OfferChoice = {
  id: string
  code: string
  percent: number
  /** When it stops working, ISO; null when it has no end date. */
  expiresAt: string | null
}

const noDiscount = 'none'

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
  maxDiscountPercent,
  value,
  onChange,
  disabled = false,
  settingsHref
}: {
  codes: OfferChoice[]
  maxDiscountPercent: number | null
  value: PopupOffer
  onChange: (offer: PopupOffer) => void
  disabled?: boolean
  /** Where the owner adds a discount code (the Settings page). */
  settingsHref: '/settings'
}) {
  const groupId = useId()
  const buttons = useRef<(HTMLButtonElement | null)[]>([])
  const options: { key: string; offer: PopupOffer }[] = [
    ...codes.map((c) => ({
      key: c.id,
      offer: {
        mode: 'code' as const,
        codeId: c.id,
        code: c.code,
        percent: c.percent
      }
    })),
    { key: noDiscount, offer: { mode: 'none' as const } }
  ]
  const chosenKey = value.mode === 'code' ? value.codeId : noDiscount
  // A saved code that is no longer approved matches no card: the first
  // card is then the one Tab reaches.
  const chosenIndex = Math.max(
    0,
    options.findIndex((o) => o.key === chosenKey)
  )

  const choose = (index: number) => {
    const option = options[index]
    if (!option || disabled) return
    onChange(option.offer)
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
      {codes.length === 0 ? (
        <div className="flex flex-wrap items-center gap-[var(--space-3)]">
          <p className="type-caption text-[var(--stone)]">
            {maxDiscountPercent == null
              ? 'No max discount set, so no discount yet.'
              : 'No active code within your max discount.'}
          </p>
          <ButtonLink
            href={settingsHref}
            label="Add a code"
            kind="quiet"
            size="row"
          />
        </div>
      ) : null}
      <div
        role="radiogroup"
        aria-labelledby={`${groupId}-label`}
        className="flex flex-wrap gap-[var(--space-2)]"
      >
        {options.map((option, index) => {
          const chosen = index === chosenIndex && option.key === chosenKey
          const code = codes[index]
          const ends = code?.expiresAt ? endsWords(code.expiresAt) : ''
          const spoken =
            option.offer.mode === 'code'
              ? `${option.offer.percent} percent off with code ${option.offer.code}${ends ? `, ${ends.toLowerCase()}` : ''}`
              : 'No discount'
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
              {option.offer.mode === 'code' ? (
                <>
                  <span className="type-body-strong" aria-hidden>
                    {option.offer.percent}% off
                  </span>
                  <span
                    className="type-caption font-mono text-[var(--stone)]"
                    aria-hidden
                  >
                    {option.offer.code}
                  </span>
                </>
              ) : (
                <>
                  <span className="type-body-strong" aria-hidden>
                    No discount
                  </span>
                  <span
                    className="type-caption text-[var(--stone)]"
                    aria-hidden
                  >
                    Sign-up only
                  </span>
                </>
              )}
            </button>
          )
        })}
      </div>
    </div>
  )
}
