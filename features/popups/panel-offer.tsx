'use client'

import { CodeDelivery } from './editor-settings'
import { OfferChooser } from './offer-chooser'
import { changeOffer } from './offer-pick'
import type { PanelProps } from './panel'

/** POP-EDIT-001: what shoppers get, and how they get it. */
export function OfferPanel(props: PanelProps) {
  const { view, draft, changeDraft, readOnly } = props
  return (
    <div data-popup-field="offer">
      <OfferChooser
        codes={view.codes}
        offers={view.offers}
        newVisitor={view.newVisitor}
        value={draft.offer}
        onChange={(offer) => changeDraft(changeOffer(draft, offer, view))}
        disabled={readOnly}
      />
      <CodeDelivery {...props} />
    </div>
  )
}
