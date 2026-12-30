'use client'
import { ActionButton } from '@/components/gros/action'
import { addDiscountCode } from '@/features/offers/actions'
import { codeOfferLabel, type CodeOffer } from './code-offer'

/** GROS-SMART-002: saves the code he named; the action checks all of it again. */
export function SaveCode({ offer }: { offer: CodeOffer }) {
  return (
    <div className="my-5">
      <ActionButton
        action={addDiscountCode}
        label={codeOfferLabel(offer)}
        kind="outline"
        fields={{
          code: offer.code,
          percent: String(offer.percent),
          expires: offer.expires ?? ''
        }}
      />
    </div>
  )
}
