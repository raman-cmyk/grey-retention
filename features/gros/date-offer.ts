import { z } from 'zod'
import { nextOccurrence } from '@/features/holidays/entries'

/**
 * GROS-SMART-008: a day of the brand the owner names in the chat (its
 * anniversary, a launch, a fair, his own sale), offered as one button under
 * the reply. The model only says what it heard. Code checks that he wrote
 * the day himself next to a word of its name, so nothing invented is ever
 * offered. His click adds it to Holidays, where planning reads it.
 */
export const dateHeard = z
  .object({
    name: z.string().max(200),
    /** yyyy-mm-dd, the next time it happens. */
    date: z.string().max(40),
    every_year: z.boolean()
  })
  .nullable()
  // An odd offer never costs the owner his answer.
  .catch(null)
export type DateHeard = z.infer<typeof dateHeard>

export const dateOfferSchema = z.object({
  name: z.string().min(2).max(80),
  date: z.iso.date(),
  everyYear: z.boolean()
})
export type DateOffer = z.infer<typeof dateOfferSchema>

/** The languages store owners write a month in; the button uses English. */
const languages = 'en en-GB es fr de it pt nl sv da nb pl cs tr hi'.split(' ')
const plain = (text: string) => text.normalize('NFC').toLowerCase()
const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const at = (date: string) => new Date(`${date}T12:00:00Z`)

/** "march", "mar", "marzo", "märz" … for the month of `date`. */
const monthNames = (date: string) => [
  ...new Set(
    languages.flatMap((language) =>
      (['long', 'short'] as const).map((month) =>
        plain(
          new Intl.DateTimeFormat(language, {
            day: 'numeric',
            month,
            timeZone: 'UTC'
          })
            .formatToParts(at(date))
            .find((p) => p.type === 'month')!.value
        ).replace(/\.$/, '')
      )
    )
  )
]

/** He wrote this day and month: "14 March", "March 14th", "14/3", "14 de marzo". */
function writesDay(text: string, date: string) {
  const [, m, d] = date.split('-').map(Number) as [number, number, number]
  const month = `(?:${monthNames(date).map(escaped).join('|')})\\.?`
  const day = `0?${d}(?:st|nd|rd|th|er|e|\\.|º|ª)?`
  // "14 to 16 March" starts on 14 March.
  const until =
    '(?:\\s?(?:-|–|to|until|till|bis|au|al|a|t/m)\\s?\\d{1,2}(?:st|nd|rd|th|\\.)?)?'
  const words = `(?<![\\p{L}\\d.,$€£])(?:${day}${until}\\s*(?:of |de |d')?\\s*${month}|${month}\\s+(?:the )?${day})(?![\\p{L}\\d%])`
  const mark = '[./-]'
  const numbers = `(?<![\\d.,/$€£-])(?:0?${d}${mark}0?${m}|0?${m}${mark}0?${d})(?:${mark}(?:\\d{4}|\\d{2}))?(?![\\d%]|[./-]\\d)`
  const iso = `(?<!\\d)\\d{4}${date.slice(4)}(?!\\d)`
  return new RegExp(`${words}|${numbers}|${iso}`, 'u').test(plain(text))
}

/** Weeks he is closed are not a day to email about. */
const closed =
  /(?<!\p{L})(?:closed|closing|shut|vacation|on holidays?|days? off|no (?:e-?)?mails?|not send\w*|geschlossen|betriebsferien|fermés?|fermée?s?|congés|cerrad[oa]s?|vacaciones|chius[oiae]|ferie|fechad[oa]s?|férias|gesloten|vakantie|stängt|lukket|zamknięt\p{L}*|kapalı)(?!\p{L})/iu

/** What the model heard as a button to show; null when it does not hold. */
export function dateOffer(
  heard: DateHeard | undefined,
  said: {
    /** The owner's messages in this conversation, the latest last. */
    messages: readonly string[]
    /** Today in the store's timezone, yyyy-mm-dd. */
    today: string
    /** The days behind "next Friday" in the message he sent now. */
    relative?: readonly string[]
  }
): DateOffer | null {
  if (!heard || !z.iso.date().safeParse(heard.date).success) return null
  const name = heard.name.replace(/[\s\p{Cc}]+/gu, ' ').trim()
  if ([...name].length < 2 || name.length > 80 || closed.test(name)) return null
  const { today, messages } = said
  const next = nextOccurrence(`2000${heard.date.slice(4)}`, today)
  // 29 February every year would be kept as the 28th: he adds it himself.
  if (next.slice(5) !== heard.date.slice(5)) return null

  const months = monthNames(heard.date)
  const telling = (plain(name).match(/\p{L}[\p{L}\p{M}]{2,}/gu) ?? []).filter(
    (word) => !months.includes(word)
  )
  const names = (text: string | undefined) =>
    !!text &&
    telling.some((word) =>
      new RegExp(`(?<![\\p{L}\\p{M}])${word}`, 'u').test(plain(text))
    )
  const latest = messages.length - 1
  const own = messages.some((text, i) => {
    const spoken =
      i === latest && !!said.relative?.includes(heard.date) && !heard.every_year
    if (!spoken && !writesDay(text, heard.date)) return false
    if (closed.test(text)) return false
    if (!names(text) && !names(messages[i - 1]) && !names(messages[i + 1]))
      return false
    if (heard.every_year || spoken) return true
    // The year he wrote; without one, the next time this day comes.
    const years: string[] = text.match(/(?<!\d)(?:19|20)\d{2}(?!\d)/g) ?? []
    return years.length
      ? years.includes(heard.date.slice(0, 4))
      : heard.date === next
  })
  if (!own) return null
  if (heard.every_year) return { name, date: next, everyYear: true }
  // Planning looks ahead: a day that is over, or today, is no use to it.
  return heard.date > today
    ? { name, date: heard.date, everyYear: false }
    : null
}

/** The button's words say all that is saved. */
export function dateOfferLabel({ name, date, everyYear }: DateOffer) {
  const day = new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
    ...(everyYear ? {} : { weekday: 'short', year: 'numeric' })
  })
    .format(at(date))
    .replace(',', '')
  return `Add to Holidays: ${name}, ${day}${everyYear ? ', every year' : ''}`
}
