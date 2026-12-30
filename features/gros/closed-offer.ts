import { z } from 'zod'
import {
  closedSpan,
  closedWords,
  shiftDay
} from '@/features/holidays/closed-days'
import { closedStretches, mayBeClosed } from './closed-said'

/**
 * GROS-SMART-011: days the owner says he is closed or wants no emails, as
 * one button under the reply. The model only says which days it heard. Code
 * checks that he wrote that stretch himself, next to words that say so. His
 * click keeps those days free of campaign emails in later plans.
 */
export const closedHeard = z
  .object({
    /** yyyy-mm-dd, the first and the last day without emails. */
    from: z.string().max(40),
    to: z.string().max(40)
  })
  .nullable()
  .catch(null)
export type ClosedHeard = z.infer<typeof closedHeard>

export const closedOfferSchema = z.object({
  from: z.iso.date(),
  to: z.iso.date()
})
export type ClosedOffer = z.infer<typeof closedOfferSchema>

type Said = Parameters<typeof closedStretches>[0]

const usable = (heard: ClosedHeard | undefined, today: string) => {
  const days = closedOfferSchema.safeParse(heard)
  if (!days.success) return null
  const { from, to: last } = days.data
  return from <= last && last <= shiftDay(from, closedSpan) && last >= today
    ? days.data
    : null
}

/** What the model heard as a button to show; null when he did not write it. */
export function closedOffer(
  heard: ClosedHeard | undefined,
  said: Said
): ClosedOffer | null {
  const days = usable(heard, said.today)
  return days &&
    closedStretches(said).some(
      ([from, last]) => from === days.from && last === days.to
    )
    ? days
    : null
}

/**
 * GROS heard closed days but code could not find them in his words: he gets
 * the way to write them, so he is never left without a way to save them.
 */
export const closedHelp = (heard: ClosedHeard | undefined, said: Said) =>
  !!usable(heard, said.today) &&
  !closedOffer(heard, said) &&
  mayBeClosed(said.messages)
export const closedHelpWords =
  'To keep days free of campaign emails, write the first and the last day in one message, like: closed 3 to 10 January.'

/** The button's words say all that is saved. */
export const closedOfferLabel = (offer: ClosedOffer) =>
  `No campaign emails: ${closedWords(offer)}`

/** The emails of a month plan that land on a day he is closed, in words. */
export function closedClash(
  campaigns: readonly { date: string; title: string }[],
  closed: readonly ClosedOffer[]
) {
  const on = campaigns.filter((c) =>
    closed.some(({ from, to: last }) => from <= c.date && c.date <= last)
  )
  if (!on.length) return null
  const names = on
    .slice(0, 5)
    .map((c) => `“${c.title}” (${closedWords({ from: c.date, to: c.date })})`)
  const them = on.length === 1 ? 'it' : 'them'
  return `You are closed on the day of: ${names.join(', ')}${on.length > 5 ? ` and ${on.length - 5} more` : ''}. Ask me to move ${them}, or keep ${them}.`
}
