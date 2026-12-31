'use client'

import { ArrowRight } from 'lucide-react'
import type { PopupOffer } from '../content'
import type { OfferTestLine } from './read'
import styles from './offer-test.module.css'
import { sideLabel } from './model'

/**
 * POP-OFFER-TEST-001: the popup editor's one row for a test of two offers:
 * the way in, the running test, or why it cannot start yet.
 */
export function OfferTestEntry({
  offer,
  test,
  live,
  dirty,
  disabled,
  onOpen
}: {
  popupId: string
  /** The offer in the editor now. */
  offer: PopupOffer
  test: OfferTestLine | null
  live: boolean
  /** Changes that visitors do not see yet: unsaved, or not gone live. */
  dirty: boolean
  disabled: boolean
  /** Saves first when needed, then opens `/popups/[popupId]/offer-test`. */
  onOpen: () => void
}) {
  const wait = test
    ? null
    : !live
      ? 'Once your popup is live'
      : dirty
        ? 'Go live with your changes first'
        : null
  return (
    <button
      type="button"
      className={styles.entry}
      disabled={disabled || !!wait}
      onClick={onOpen}
    >
      <span>
        <strong>
          {test?.status === 'running'
            ? 'Testing two offers'
            : test
              ? 'Offer test done'
              : 'Test against another offer'}
        </strong>
        <span>{test?.words ?? wait ?? sideLabel(offer)}</span>
      </span>
      {wait ? null : <ArrowRight size={18} aria-hidden="true" />}
    </button>
  )
}
