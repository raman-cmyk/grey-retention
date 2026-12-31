'use client'

import { Plus } from 'lucide-react'
import type { ReactNode } from 'react'
import { AwayLink } from './away-link'
import { offersHref } from './autosetup'
import { CodeDelivery, givesCode } from './code-delivery'
import { offerCode, offerLabel, type PopupOffer } from './content'
import { visitorName } from './visitors'
import { OfferChooser } from './offer-chooser'
import { approvedOfferIds, changeOffer, offerIdOf } from './offer-pick'
import type { PanelProps } from './panel'
import { RowGroup, RowProblem } from './panel-rows'
import styles from './panel-rows.module.css'
import own from './panel-offer.module.css'

/** POP-EDIT-001: what shoppers get, and how they get it. */
export function OfferPanel(
  props: PanelProps & {
    /** Testing this offer against another one; its own thread builds it. */
    offerTest?: ReactNode
  }
) {
  const { view, draft, changeDraft, readOnly, goToStep } = props
  const approved = approvedOfferIds({ codes: view.codes, offers: view.offers })
  const groups = draft.groups ?? []
  const groupGone = groups.some((g) => !approved.has(offerIdOf(g.offer)!))
  const choose = (offer: PopupOffer) => {
    const next = changeOffer(draft, offer, view)
    // Choosing what it already gives changes nothing.
    const said = (c: typeof draft) => JSON.stringify([c.offer, c.groups ?? []])
    if (said(next) !== said(draft)) changeDraft(next)
  }
  return (
    <div className={styles.panel}>
      <section
        aria-label="Offer"
        data-popup-field="offer"
        className={own.offer}
      >
        <OfferChooser
          codes={view.codes}
          offers={view.offers}
          newVisitor={view.newVisitor}
          value={draft.offer}
          onChange={choose}
          disabled={readOnly}
          needed={view.template.compiled.boundSlots.includes('offerValue')}
        />
        {readOnly ? null : (
          <AwayLink href={`${offersHref}?edit=1`}>
            <Plus size={16} aria-hidden="true" />
            Add an offer
          </AwayLink>
        )}
      </section>
      {props.offerTest}
      {givesCode(draft) ? (
        <div className={styles.rows}>
          <CodeDelivery
            content={draft}
            change={(next) => {
              changeDraft(next)
              goToStep('success')
            }}
            readOnly={readOnly}
          />
        </div>
      ) : null}
      {groups.length || view.groups?.length ? (
        <RowGroup title="Other shoppers">
          {groups.length ? (
            groups.map((g) => (
              <div key={g.group} className={own.group}>
                <span>{visitorName(g.group)}</span>
                <b>{offerLabel(g.offer)}</b>
                <code>{offerCode(g.offer)}</code>
              </div>
            ))
          ) : (
            <div className={own.group}>
              <span>Everyone</span>
              <b>Same offer</b>
            </div>
          )}
          {groupGone ? (
            <RowProblem>
              One of these has ended or is above your limit. Choose the offer
              above again.
            </RowProblem>
          ) : null}
        </RowGroup>
      ) : null}
    </div>
  )
}
