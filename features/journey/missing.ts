import { names } from '@/features/campaign-workspace/next-ideas'
import type { FlowCard, SlotKey } from './map'
import type { JourneyRead } from './read'

/**
 * A flow that starts some other way (a segment) has no place on the journey,
 * yet it may do the job of one that looks missing. Its name is only ever used
 * to say so, never to place it.
 */
const called: [slots: SlotKey[], name: RegExp][] = [
  [['welcome'], /welcome/i],
  [['checkout', 'cart'], /abandon|\bcart\b|checkout/i],
  [
    ['again', 'second'],
    /replenish|re-?order|refill|next order|(second|2nd|repeat) (order|purchase)/i
  ],
  [
    ['winBack', 'lost'],
    /win.?back|lapsed|at.?risk|miss you|re-?engage|come back/i
  ]
]
/** Stores often start these from a segment. */
const oftenElsewhere: SlotKey[] = ['firstProduct', 'second', 'best']

/** Why a missing flow may not be missing; null when nothing says so. */
export function maybeHave(slot: SlotKey, other: FlowCard[]): string | null {
  const name = called.find(([slots]) => slots.includes(slot))?.[1]
  const like = other.find((f) => f.status === 'live' && name?.test(f.name))
  if (like) return `Your flow “${like.name}” may already do this`
  return other.length && oftenElsewhere.includes(slot)
    ? 'You may already have this one'
    : null
}

/** The pair whose one campaign was made: new buyers need a flow for it. */
export type CrossSell = { bought: string; show: string }

export const crossSellMissing = (
  journey: Pick<JourneyRead, 'complete' | 'afterOrder'>,
  { bought, show }: CrossSell
) =>
  journey.complete &&
  !journey.afterOrder.some(
    (words) =>
      /cross.?sell|up.?sell/i.test(words) ||
      names(words, show) ||
      names(words, bought)
  )
