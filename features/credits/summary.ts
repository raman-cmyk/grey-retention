import { z } from 'zod'
import type { Buying } from './buying'

/**
 * GROS-CREDITS-001: a store's credits, as the Credits section, the bar and
 * the Create buttons read them. Amounts are micro-dollars of credits, never
 * the real AI cost.
 */
export const creditSummarySchema = z.object({
  plan: z.string().nullable(),
  /** Null before the store's first AI call: its month has not started. */
  endsAt: z.string().nullable(),
  includedMicro: z.number(),
  freeLeftMicro: z.number(),
  boughtLeftMicro: z.number(),
  dailyLimitMicro: z.number(),
  usedMicro: z.number(),
  /** Why no new AI work starts: out of credits, or today's limit on free ones. */
  stop: z.enum(['empty', 'daily']).nullable(),
  /** False once the plan is cancelled or its trial has ended. */
  planOpen: z.boolean(),
  added: z.array(
    z.object({
      id: z.number(),
      kind: z.enum(['purchase', 'gift', 'removed']),
      micro: z.number(),
      at: z.string()
    })
  )
})
export type CreditSummary = z.infer<typeof creditSummarySchema>

/** What a store can buy, in dollars; $1 buys $1 of credits. */
export const creditPacks = [20, 50, 100] as const

const dollars = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD'
})

/** "$18.20", rounded down: never more than the store has. */
export function creditMoney(micro: number) {
  return dollars.format(
    (Math.sign(micro) * Math.floor(Math.abs(micro) / 10_000)) / 100
  )
}

type Stopped = Pick<
  CreditSummary,
  'stop' | 'planOpen' | 'dailyLimitMicro' | 'freeLeftMicro' | 'boughtLeftMicro'
>

/**
 * Why GROS starts no new work; null when it can. A plan that ended is said
 * where the work starts, not as credits that ran out.
 */
export function creditStopReason(credits: Stopped): string | null {
  if (!credits.planOpen || !credits.stop) return null
  if (credits.stop === 'daily')
    return `GROS uses up to ${creditMoney(credits.dailyLimitMicro)} of free credits a day, and today’s are used up. You can go on tomorrow.`
  const left = credits.freeLeftMicro + credits.boughtLeftMicro
  return left < 10_000
    ? 'You are out of GROS credits.'
    : `You have only ${creditMoney(left)} of GROS credits left, too little to start new work.`
}

/** How this person gets more credits. */
export const moreCredits: Record<Buying, string> = {
  open: 'Buy more in Settings, under Credits.',
  sample: 'Buy more in Settings, under Credits.',
  closed: 'Ask GROS support for more.',
  not_owner: 'Ask this workspace’s owner for more.'
}

/** The reason and what to do about it, for the click that was refused. */
export function creditStopWords(
  credits: Stopped,
  buying: Buying
): string | null {
  const reason = creditStopReason(credits)
  return reason && `${reason} ${moreCredits[buying]}`
}

/** What the return from the payment page says on Settings. */
export const creditNotices: Record<string, string> = {
  added: 'Payment received. Your credits are ready to use.',
  checking:
    'Your payment is being confirmed. Your credits appear here in a few minutes.',
  cancelled: 'No payment was made.'
}
