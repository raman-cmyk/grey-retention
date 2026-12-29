import { names } from '@/features/campaign-workspace/next-ideas'
import type { JourneyRead } from './read'
import type { SlotKey, SlotView } from './map'

/**
 * CAMP-NEXT-001: the emails one person's timing starts (a first order that
 * wants a second, a late customer, a refill, a cart, a welcome) are flows,
 * never campaigns. This says which of them the store does not have on.
 * One live flow covers its whole job; then nothing is said.
 */
const jobs: { slots: SlotKey[]; called: RegExp }[] = [
  { slots: ['welcome'], called: /welcome/i },
  { slots: ['checkout', 'cart'], called: /abandon|\bcart\b|checkout/i },
  {
    slots: ['again', 'second'],
    called:
      /replenish|re-?order|refill|next order|(second|2nd|repeat) (order|purchase)/i
  },
  {
    slots: ['winBack', 'lost'],
    called: /win.?back|lapsed|at.?risk|miss you|re-?engage|come back/i
  }
]

export function missingFlows(
  journey: Pick<JourneyRead, 'stages' | 'other' | 'complete'>,
  /** The places GROS is building a flow for now. */
  building: ReadonlySet<SlotKey> = new Set()
): Set<SlotKey> {
  // With a flow or an event not read, "missing" could be wrong.
  if (!journey.complete) return new Set()
  const slots = new Map<SlotKey, SlotView>(
    journey.stages.flatMap((s) => s.slots.map((slot) => [slot.key, slot]))
  )
  return new Set(
    jobs.flatMap(({ slots: keys, called }) => {
      const mine = keys.flatMap((key) => slots.get(key) ?? [])
      const covered =
        mine.some(
          (s) => building.has(s.key) || s.flows.some((f) => f.status === 'live')
        ) ||
        // Started some other way (a segment), so it has no place here. Its
        // name is only ever used to say less.
        journey.other.some((f) => f.status === 'live' && called.test(f.name))
      if (covered) return []
      const one =
        mine.find((s) => s.flows.length) ??
        mine.find((s) => s.state === 'arriving' || s.state === null)
      return one ? [one.key] : []
    })
  )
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
