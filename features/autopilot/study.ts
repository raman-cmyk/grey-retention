import {
  minRecipients,
  sendParts,
  type HistorySnapshot,
  type SentEmail
} from '@/features/onboarding/history/facts'
import type { Study } from './contracts'

const middle = (numbers: number[]) => {
  const sorted = [...numbers].sort((a, b) => a - b)
  const half = Math.floor(sorted.length / 2)
  return sorted.length % 2
    ? sorted[half]!
    : (sorted[half - 1]! + sorted[half]!) / 2
}
/** Fewer similar emails than this say nothing about the next one. */
const enough = 3
const weekday = (date: string) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString('en-US', {
    weekday: 'long',
    timeZone: 'UTC'
  })

/**
 * AUTOPILOT-001, the first step: what the store's own past campaigns show.
 * Counted by code from what Klaviyo says; a number that is not known is left
 * out, never guessed.
 */
export function studyOf(history: HistorySnapshot): Study {
  const dated = history.sent.map((email) => ({
    email,
    date: sendParts(email.sentAt, email.strategy, history.timezone).date
  }))
  // Small tests and emails still collecting orders say nothing yet.
  const counted = dated.filter(
    ({ email }) => !email.collecting && (email.recipients ?? 0) >= minRecipients
  )
  const money = counted.some(({ email }) => email.revenuePerRecipient)
  const score = (email: SentEmail) =>
    (money ? email.revenuePerRecipient : email.clickRate) ?? 0
  const best = counted
    .filter(({ email }) => email.subject && score(email) > 0)
    .sort((a, b) => score(b.email) - score(a.email))
    .slice(0, 3)
    .map(({ email, date }) => ({
      subject: email.subject!,
      date,
      clickRate: email.clickRate,
      perRecipient: email.revenuePerRecipient
    }))
  const days = new Map<string, number[]>()
  for (const { email, date } of counted)
    if (email.clickRate !== null)
      days.set(weekday(date), [
        ...(days.get(weekday(date)) ?? []),
        email.clickRate
      ])
  const ranked = [...days]
    .filter(([, rates]) => rates.length >= enough)
    .map(([day, rates]) => ({ day, rate: middle(rates) }))
    .sort((a, b) => b.rate - a.rate)
  const rpr = (offer: boolean) =>
    counted.flatMap(({ email }) =>
      email.offer === offer && email.revenuePerRecipient !== null
        ? [email.revenuePerRecipient]
        : []
    )
  const [withOffer, without] = [rpr(true), rpr(false)]
  return {
    sent: history.sent.length,
    perWeek: history.sendsPerWeek,
    sendTime: history.usualSendTime,
    // One day alone, or two alike, is no best day.
    bestDay:
      ranked.length > 1 && ranked[0]!.rate > ranked[1]!.rate
        ? ranked[0]!.day
        : null,
    best,
    offers:
      withOffer.length >= enough && without.length >= enough
        ? {
            share:
              counted.filter(({ email }) => email.offer).length /
              counted.length,
            withOffer: middle(withOffer),
            without: middle(without)
          }
        : null,
    currency: history.currency,
    scheduled: history.scheduled.length
  }
}

const cash = (amount: number, currency: string | null) =>
  currency
    ? new Intl.NumberFormat('en-US', {
        style: 'currency',
        currency,
        maximumFractionDigits: 2
      }).format(amount)
    : amount.toFixed(2)

/** The study in GROS's words, a sentence each. */
export function studyWords(study: Study): string[] {
  if (!study.sent)
    return [
      'I found no sent campaigns in your Klaviyo, so I start from your brand, your products and the dates ahead.'
    ]
  const first = study.best[0]
  return [
    `I read ${study.sent} ${study.sent === 1 ? 'campaign' : 'campaigns'} you sent in the last year. Lately you send about ${study.perWeek} a week${study.sendTime ? `, mostly around ${study.sendTime}` : ''}.`,
    ...(first
      ? [
          `Your best one was “${first.subject}”${
            first.perRecipient
              ? `, with ${cash(first.perRecipient, study.currency)} for every person who got it`
              : first.clickRate
                ? `, where ${(first.clickRate * 100).toFixed(1)}% clicked`
                : ''
          }.`
        ]
      : []),
    ...(study.bestDay ? [`People click most on ${study.bestDay}s.`] : []),
    ...(study.offers
      ? [
          study.offers.withOffer > study.offers.without * 1.1
            ? `Emails with an offer earn more: ${cash(study.offers.withOffer, study.currency)} per person, against ${cash(study.offers.without, study.currency)} without one.`
            : `Emails without an offer do as well as those with one, so you do not need a discount every time.`
        ]
      : [])
  ]
}
