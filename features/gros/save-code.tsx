'use client'
import { ActionButton } from '@/components/gros/action'
import { addDiscountCode, makeDiscountCode } from '@/features/offers/actions'
import { codeOfferLabel, type CodeOffer } from './code-offer'

/**
 * GROS-SMART-002: saves the code he named, or makes the new one he asked for
 * (OFFER-CODES-001); the action checks all of it again.
 */
export function SaveCode({ offer }: { offer: CodeOffer }) {
  return (
    <div className="my-5">
      <ActionButton
        action={offer.make ? makeDiscountCode : addDiscountCode}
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
