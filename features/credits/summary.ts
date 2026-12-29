import { z } from 'zod'
import type { Buying } from './buying'

/**
 * GROS-CREDITS-001: a store's credits, as the Credits section, the bar and
 * the Create buttons read them. Amounts are micro-dollars of credits, never
 * the real AI cost. People see credits (CREDITS-002): one is $0.10.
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

/** The kinds of work that use credits; `other` belongs to no single job. */
export const creditKinds = ['email', 'plan', 'popup', 'chat', 'other'] as const

/** CREDITS-002: what used this month's credits, as the AI really used them. */
export const creditUsageSchema = z.object({
  jobs: z.array(
    z.object({
      kind: z.enum(creditKinds),
      ref: z.string().nullable(),
      /** The email's subject or the popup's name, when there is one. */
      name: z.string().nullable(),
      /** The first day of a 15-day plan. */
      startsOn: z.string().nullable(),
      micro: z.number(),
      at: z.string()
    })
  ),
  /** What this store's finished work usually takes; absent until known. */
  usual: z.object({ email: z.number().optional(), plan: z.number().optional() })
})
export type CreditUsage = z.infer<typeof creditUsageSchema>

/** What a store can buy, in dollars; $1 buys 10 credits. */
export const creditPacks = [20, 50, 100] as const

/** One credit, in the ledger's micro-dollars. */
const creditMicro = 100_000
export const packCredits = (dollars: number) =>
  (dollars * 1_000_000) / creditMicro

const whole = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 })
const tenths = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 })

/** "182": whole credits, rounded down, never more than the store has. */
export function creditCount(micro: number) {
  const count = Math.floor(Math.abs(micro) / creditMicro)
  return `${micro < 0 && count ? '-' : ''}${whole.format(count)}`
}

/** "182 credits", "1 credit". */
export function creditWords(micro: number) {
  const count = creditCount(micro)
  return `${count} ${count === '1' ? 'credit' : 'credits'}`
}

/** What a job used: tenths while it is small, so no job reads as free. */
export function creditsUsed(micro: number) {
  const count = micro / creditMicro
  if (count > 0 && count < 0.1) return 'Under 0.1'
  return count < 9.95 ? tenths.format(count) : whole.format(count)
}

/** An estimate from past work, never below 1. */
export const usualCredits = (micro: number) =>
  whole.format(Math.max(1, Math.round(micro / creditMicro)))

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
    return `GROS uses up to ${creditWords(credits.dailyLimitMicro)} of your monthly ones a day, and today’s are used up. You can go on tomorrow.`
  const left = credits.freeLeftMicro + credits.boughtLeftMicro
  return left < creditMicro
    ? 'You are out of GROS credits.'
    : `You have only ${creditWords(left)} left, too little to start new work.`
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
