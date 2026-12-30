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
export const languages =
  'en en-GB es fr de it pt nl sv da nb pl cs tr hi'.split(' ')
export const plain = (text: string) => text.normalize('NFC').toLowerCase()
export const escaped = (text: string) =>
  text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const at = (date: string) => new Date(`${date}T12:00:00Z`)

/**
 * "march", "mar", "marzo", "märz" … for the month of `date`. Czech writes a
 * short month as its number ("3."): that is no name, or "15 seats" would be
 * the 1st of May.
 */
export const monthNames = (date: string) =>
  [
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
  ].filter((name) => /\p{L}/u.test(name))

/** What stands between two days: "14 to 16", "14–16", "vom 14. bis zum 16.". */
export const between =
  "(?:-|–|—|,|&|/|to|through|thru|until|till|bis(?: zum)?|jusqu['’]au|au|hasta(?: el)?|fino al|até|al|a|tot(?: en met)?|t/m|and|et|y|e|und|en|och|og|i)(?: the| de| den| el| le| o)?"

export type Written = { start: number; end: number; year: string | null }

/**
 * Where he wrote this day and month, and the year he put next to it:
 * "14 March", "March 14th, 2027", "14/3", "14. 3. 2027", "14 de marzo".
 */
export function writtenDays(text: string, date: string): Written[] {
  const [, m, d] = date.split('-').map(Number) as [number, number, number]
  const month = `(?:${monthNames(date).map(escaped).join('|')})\\.?`
  const day = `0?${d}(?:st|nd|rd|th|er|e|:e|:a|\\.|º|ª|°)?`
  const first =
    d === 1 ? '|first of |premier |primero de |primeiro de |primo ' : ''
  // "14 to 16 March" and "14, 15 and 16 March" start on 14 March.
  const more = `(?:\\s?(?:${between})\\s?\\d{1,2}(?!\\d)(?:st|nd|rd|th|\\.)?){0,4}`
  const year =
    "(?:[\\s,./-]*(?:de |del |of )?(?<year>(?:19|20)\\d{2}(?!\\d)|['’]\\d{2}(?!\\d)))?"
  const shapes = [
    `(?<![\\p{L}\\d.,$€£])(?:(?:${day}${more}[\\s-]*(?:of |de |d')?\\s*${first})${month}|${month}[\\s-]+(?:the )?${day}${more})(?![\\p{L}\\d%])${year}`,
    `(?<![\\d.,/$€£-])(?:0?${d}[/-]0?${m}|0?${m}[/-]0?${d})(?:[/-](?<year>\\d{4}|\\d{2}))?(?![\\d%]|[./-]\\d)`,
    // With dots only day first, and closed by a dot: "14.3" can be a price.
    `(?<![\\p{L}\\d.,$€£])0?${d}\\. ?0?${m}\\.(?: ?(?<year>\\d{4}|\\d{2}))?(?!\\d|\\s?%)`,
    `(?<!\\d)(?<year>\\d{4})[-./]0?${m}[-./]0?${d}(?!\\d)`
  ]
  return shapes.flatMap((shape) =>
    [...text.matchAll(new RegExp(shape, 'giu'))].map((found) => ({
      start: found.index,
      end: found.index + found[0].length,
      year: found.groups?.year?.replace(/^['’]?(\d{2})$/, '20$1') ?? null
    }))
  )
}

/** The sentence around the day: "The shop is closed on Sundays" is another. */
export function sentenceOf(text: string, { start, end }: Written) {
  const before = text.slice(0, start)
  const from = Math.max(
    ...[...before.matchAll(/[.!?]\s|\n/g)].map((m) => m.index + 1),
    0
  )
  const rest = text.slice(end)
  // "14 March." ends the sentence; "14. 3. ist geschlossen" goes on.
  const ended =
    text[end - 1] === '.' &&
    (/\p{L}{4,}\.$/u.test(text.slice(start, end)) || /^\s+\p{Lu}/u.test(rest))
  const stop = ended ? 0 : rest.search(/[.!?](?:\s|$)|\n/)
  return text.slice(from, stop < 0 ? text.length : end + stop)
}

/** Weeks he is closed, or a day without emails, are not to email about. */
const closed =
  /(?<!\p{L})(?:closed|closing(?!\s+(?:down\s+)?(?:sale|party|event))|shut|(?:are|am|is|be|we['’]?re|i['’]?m) (?:all )?away|on (?:a |our )?(?:vacation|leave|holidays?)|days? off|no (?:e-?)?mails?|not send\w*|(?:don['’]?t|do not|never) (?!forget)(?:(?:want|wish|need|plan) to |ever |please )?(?:send|e-?mail|mail|write)\w*|geschlossen|betriebsferien|fermés?|fermée?s?|congés|cerrad[oa]s?|vacaciones|chius[oiae]|ferie|fechad[oa]s?|férias|gesloten|vakantie|stängt|lukket|zamknięt\p{L}*|kapalı)(?!\p{L})/iu
/** "Put it on Holidays" is the page of the app. */
const page =
  /\b(?:put|add|save|keep|note|mark|store|write|list|set|remember)\b[^.!?\n]{0,40}\bon (?:my |our |the )?holidays\b/gi
export const isClosed = (text: string) => closed.test(text.replace(page, ' '))
const thatDay =
  /(?<!\p{L})(?:(?:that|this) (?:day|date)|then|ce jour|ese día|esse dia|quel giorno|die dag|diese[mnr]? tag|an dem tag)(?!\p{L})/iu
/** "No emails that day" after it is about the same day. */
const closedThatDay = (text: string | undefined) =>
  !!text && text.split(/[.!?]\s|\n/).some((s) => thatDay.test(s) && isClosed(s))

/** Words that say nothing about which day it is. */
const filler = new Set(
  'the and our for day days new with from this that your all are notre nos les des pour une der die das und den dem unser unsere für nuestro nuestra los las del para una nostro nostra per gli nosso nossa onze het een voor vår'.split(
    ' '
  )
)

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
  if ([...name].length < 2 || name.length > 80 || isClosed(name)) return null
  const { today } = said
  const messages = said.messages.map((text) => text.normalize('NFC'))
  const next = nextOccurrence(`2000${heard.date.slice(4)}`, today)
  // 29 February every year would be kept as the 28th: he adds it himself.
  if (next.slice(5) !== heard.date.slice(5)) return null

  const months = monthNames(heard.date)
  const telling = (plain(name).match(/\p{L}[\p{L}\p{M}]{2,}/gu) ?? []).filter(
    (word) => !months.includes(word) && !filler.has(word)
  )
  const names = (text: string | undefined) =>
    !!text &&
    telling.some((word) =>
      new RegExp(`(?<![\\p{L}\\p{M}])${word}`, 'u').test(plain(text))
    )
  /** The year he wrote; without one, the next time this day comes. */
  const rightYear = (sentence: string, { year }: Written) => {
    const asked = heard.date.slice(0, 4)
    if (year) return year === asked
    // "In 2028 we launch on 8 January"; "2000 candles" is no year ahead.
    const later = (sentence.match(/(?<!\d)20\d{2}(?!\d)/g) ?? []).filter(
      (y) => y > next.slice(0, 4)
    )
    return later.length ? later.includes(asked) : heard.date === next
  }
  const latest = messages.length - 1
  const own = messages.some((text, i) => {
    // The name is in this message, or in one right next to it.
    const near = names(text)
      ? text
      : [messages[i - 1], messages[i + 1]].find(names)
    if (!near || (near !== text && isClosed(near))) return false
    if (closedThatDay(text) || closedThatDay(messages[i + 1])) return false
    if (i === latest && said.relative?.includes(heard.date))
      return !isClosed(text)
    const days = writtenDays(text, heard.date)
    const sentences = days.map((day) => sentenceOf(text, day))
    return (
      days.length > 0 &&
      !sentences.some(isClosed) &&
      (heard.every_year || days.some((day, n) => rightYear(sentences[n]!, day)))
    )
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
