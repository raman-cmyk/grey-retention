'use client'
import { ActionButton } from '@/components/gros/action'
import { addHolidayOnce } from '@/features/holidays/actions'
import { dateOfferLabel, type DateOffer } from './date-offer'

/** GROS-SMART-008: adds the day he named; the action checks all of it again. */
export function SaveDate({ offer }: { offer: DateOffer }) {
  return (
    <div className="my-5">
      <ActionButton
        action={addHolidayOnce}
        label={dateOfferLabel(offer)}
        kind="outline"
        fields={{
          revision: '0',
          kind: 'event',
          name: offer.name,
          date: offer.date,
          ...(offer.everyYear ? { repeats: 'on' } : {})
        }}
      />
    </div>
  )
}
