'use client'

import { useId, useRef, type KeyboardEvent } from 'react'
import type { ShopperOffer } from '@/features/offers/plan'
import { offerCode, offerLabel, type PopupOffer } from './content'
import {
  codeOffer,
  offerIdOf,
  shopperOffer,
  type NewVisitor
} from './offer-pick'
import { RowProblem } from './panel-rows'
import styles from './offer-chooser.module.css'

/**
 * POP-001: the owner picks the popup's offer from a short list, one row per
 * offer the store may give now (codes within the biggest discount, other
 * offers within the cost limit) and one for none. The one new visitors get
 * is marked (POP-OFFER-202): choosing it lets the popup follow it, choosing
 * another keeps that one for this popup. A saved offer that can no longer be
 * given stays on top, named as such, until he chooses again. The rows are
 * one radio group: Tab reaches the chosen row, the arrow keys move and
 * choose, Space or Enter chooses. The server reads the saved offer again,
 * never the browser's.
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

type Option = { key: string; offer: PopupOffer; ends?: string; gone?: true }

export function OfferChooser({
  codes,
  offers = [],
  newVisitor = { state: 'unset' },
  value,
  onChange,
  disabled = false,
  needed = false
}: {
  codes: OfferChoice[]
  offers?: ShopperOffer[]
  newVisitor?: NewVisitor
  value: PopupOffer
  onChange: (offer: PopupOffer) => void
  disabled?: boolean
  /** This style shows an offer: it cannot go live with none. */
  needed?: boolean
}) {
  const groupId = useId()
  const buttons = useRef<(HTMLButtonElement | null)[]>([])
  const usable: Option[] = [
    ...codes.map((c) => ({
      key: c.id,
      offer: codeOffer(c),
      ends: c.expiresAt ? endsWords(c.expiresAt) : ''
    })),
    ...offers.map((o) => ({ key: o.id, offer: shopperOffer(o) })),
    { key: noOffer, offer: { mode: 'none' as const } }
  ]
  const chosenKey = offerIdOf(value) ?? noOffer
  const gone = !usable.some((o) => o.key === chosenKey)
  const options: Option[] = gone
    ? [{ key: chosenKey, offer: value, gone: true }, ...usable]
    : usable
  const pickKey =
    newVisitor.state === 'offer'
      ? offerIdOf(newVisitor.offer)
      : newVisitor.state === 'none'
        ? noOffer
        : null
  const chosenIndex = options.findIndex((o) => o.key === chosenKey)
  const problem = gone
    ? 'This offer has ended or is above your limit. Choose another.'
    : needed && chosenKey === noOffer
      ? 'This popup shows an offer. Choose one.'
      : null

  const choose = (index: number) => {
    const option = options[index]
    if (!option || disabled) return
    buttons.current[index]?.focus()
    if (option.gone) return
    const picked =
      option.key === pickKey
        ? undefined
        : // With no offer for new visitors yet, the current one stays as it is.
          pickKey === null && option.key === chosenKey
          ? value.picked
          : (true as const)
    onChange(picked ? { ...option.offer, picked } : option.offer)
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
    <div>
      <div
        role="radiogroup"
        aria-label="Offer"
        aria-describedby={problem ? `${groupId}-problem` : undefined}
        className={styles.list}
      >
        {options.map((option, index) => {
          const chosen = index === chosenIndex
          const label = offerLabel(option.offer) ?? 'No offer'
          const code = offerCode(option.offer)
          const side =
            option.key === noOffer ? 'Sign-up only' : (code ?? 'No code needed')
          const pick = option.key === pickKey
          const under = [
            option.gone ? 'Not available' : null,
            pick ? 'New visitors' : null,
            option.ends || null
          ].filter(Boolean)
          const spoken = [
            option.offer.mode === 'code'
              ? `${option.offer.percent} percent off with code ${code}`
              : code
                ? `${label} with code ${code}`
                : `${label}, ${side.toLowerCase()}`,
            option.gone ? 'not available' : null,
            option.ends ? option.ends.toLowerCase() : null,
            pick ? 'what new visitors get' : null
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
              tabIndex={chosen ? 0 : -1}
              disabled={disabled}
              data-gone={option.gone}
              onClick={() => choose(index)}
              onKeyDown={(e) => onKey(e, index)}
              className={styles.option}
            >
              <i aria-hidden="true" />
              <span aria-hidden="true">
                <b>{label}</b>
                {under.length ? <small>{under.join(' · ')}</small> : null}
              </span>
              <span className={code ? styles.code : styles.side} aria-hidden>
                {side}
              </span>
            </button>
          )
        })}
      </div>
      <div className={styles.problem}>
        <RowProblem id={`${groupId}-problem`}>{problem}</RowProblem>
      </div>
    </div>
  )
}
