'use client'
import { ActionButton } from '@/components/gros/action'
import { addClosedDays } from '@/features/holidays/actions'
import { closedOfferLabel, type ClosedOffer } from './closed-offer'

/** GROS-SMART-011: keeps his closed days; the action checks them again. */
export function SaveClosed({ offer }: { offer: ClosedOffer }) {
  return (
    <div className="my-5">
      <ActionButton
        action={addClosedDays}
        label={closedOfferLabel(offer)}
        kind="outline"
        fields={offer}
      />
    </div>
  )
}
