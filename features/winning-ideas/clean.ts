import {
  anyHolidayTerms,
  holidayTerms,
  mentions
} from '@/features/campaign-workspace/holiday-match'
import { names } from '@/features/campaign-workspace/next-ideas'
import type { IdeaNeeds } from './contract'

/** Words of a past moment beside the holidays the calendar page knows. */
const momentTerms = [
  ...anyHolidayTerms,
  ...['santa', 'rudolph', 'reindeer', 'advent', 'stocking stuffer'],
  ...['stocking stuffers', 'bfcm', 'cyber week', 'black week', 'singles day'],
  ...['lunar new year', 'chinese new year', 'st patricks day', 'memorial day'],
  ...['labor day', 'labour day', 'independence day', '4th of july'],
  ...['fourth of july', 'july 4th', 'back to school', 'prime day'],
  ...['galentine', 'veterans day', 'presidents day', 'diwali', 'ramadan', 'eid']
]
/** Words that come with a holiday of the month. */
const companions: [RegExp, string[]][] = [
  [
    /^(christmas|xmas|hanukkah|boxing day)/,
    [
      ...['santa', 'rudolph', 'reindeer', 'advent', 'holiday', 'festive'],
      ...['stocking stuffer', 'stocking stuffers']
    ]
  ],
  [/^valentine/, ['galentine']],
  [/^(black friday|cyber monday)/, ['bfcm', 'cyber week', 'black week']]
]
const southern =
  /^(Australia\/|Pacific\/Auckland|Africa\/(Johannesburg|Harare|Maputo)|America\/(Argentina|Sao_Paulo|Santiago|Montevideo|Asuncion))/

export type CleanFacts = {
  /** The key dates of the month by name; none while an old email is read. */
  events: readonly string[]
  /** Every code the store has or had, also those the old email named. */
  codes: readonly string[]
  /** Products that are sold out or gone. */
  gone: readonly string[]
  /** YYYY-MM; null while an old email is read: then no season fits. */
  month: string | null
  timezone: string
}

const months =
  'jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?'
const dated = new RegExp(
  `\\b(?:${months})\\.? \\d{1,2}\\b|\\b\\d{1,2}(?:st|nd|rd|th)?(?: of)? (?:${months})\\b|\\b\\d{1,2}[/.]\\d{1,2}(?:[/.]\\d{2,4})?\\b|\\b20\\d\\d\\b`,
  'i'
)
const priced =
  /[$€£¥₹]\s?\d|\d\s?(?:[€£¥₹]|%|percent\b|dollars?\b|euros?\b|usd\b|eur\b|gbp\b)|\bhalf price\b/i
/** SANTA20, WELCOME-10: letters and numbers in capitals. */
const codeLike = /\b(?=[A-Z0-9_-]*[A-Z])(?=[A-Z0-9_-]*\d)[A-Z0-9_-]{4,40}\b/
const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** The codes an email names: "use code SANTA". */
export const codesIn = (words: string) => [
  ...new Set(
    [
      ...words.matchAll(
        /\b(?:codes?|coupon|promo)\b[^\p{L}\p{N}\n]{0,6}(?:is[^\p{L}\p{N}\n]{1,3})?([A-Z0-9][A-Z0-9_-]{2,39})(?![a-z])/giu
      )
    ]
      .map((m) => m[1]!)
      .filter((code) => code === code.toUpperCase() && /[A-Z]/.test(code))
  )
]

/** What of a past moment still stands in a text; null when it is clean. */
export function leftOver(text: string, facts: CleanFacts): string | null {
  const code = facts.codes.find((c) =>
    new RegExp(`(?<![A-Za-z0-9])${escaped(c)}(?![A-Za-z0-9])`).test(text)
  )
  if (code || codeLike.test(text)) return 'a discount code'
  if (priced.test(text)) return 'a price or a percent'
  if (dated.test(text)) return 'a date'
  const own = facts.events.flatMap((name) => holidayTerms(name))
  const allowed = new Set([
    ...own,
    ...own.flatMap((term) =>
      companions.flatMap(([rule, words]) => (rule.test(term) ? words : []))
    )
  ])
  const old = momentTerms.find(
    (term) => !allowed.has(term) && mentions([term], text)
  )
  if (old) return `the occasion “${old}”`
  const season = /\b(summer|winter)\b/i.exec(text)?.[1]?.toLowerCase()
  if (season && season !== seasonOf(facts)) return `the season “${season}”`
  const product = facts.gone.find((title) => names(text, title))
  return product ? `the product “${product}”, which is not for sale` : null
}

/** Winter or summer in the month; null in the months between. */
function seasonOf({
  month,
  timezone
}: Pick<CleanFacts, 'month' | 'timezone'>): 'summer' | 'winter' | null {
  if (!month) return null
  const m = Number(month.slice(5, 7))
  const cold = [11, 12, 1, 2].includes(m)
  const warm = [5, 6, 7, 8].includes(m)
  if (!cold && !warm) return null
  return cold !== southern.test(timezone) ? 'winter' : 'summer'
}

const deadlineWords =
  /\b(last (?:day|chance|call|hours?)|final (?:day|hours?|call|reminder)|ends? (?:tonight|today|soon)|ending|expir\w+|countdown|deadline)\b/i
const offerWords =
  /\b(offers?|discounts?|sales?|codes?|coupons?|deals?|savings?|promotions?|free shipping|free gift)\b/i

/** What a text needs to be true, also when the AI did not say so. */
export function needsOf(text: string, said: IdeaNeeds): IdeaNeeds {
  if (said === 'deadline' || deadlineWords.test(text)) return 'deadline'
  return said === 'offer' || offerWords.test(text) ? 'offer' : 'nothing'
}
