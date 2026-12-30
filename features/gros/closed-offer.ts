import { z } from 'zod'
import {
  closedSpan,
  closedWords,
  shiftDay
} from '@/features/holidays/closed-days'
import {
  between,
  escaped,
  isClosed,
  languages,
  monthNames,
  plain,
  sentenceOf,
  writtenDays
} from './date-offer'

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

type Said = {
  /** The owner's messages in this conversation, the latest last. */
  messages: readonly string[]
  /** Today in the store's timezone, yyyy-mm-dd. */
  today: string
  /** The latest message is the one he sent now: "next week" counts. */
  now: boolean
}

// ---- Words that say he is closed ------------------------------------------

/** More ways to say it than `isClosed` knows for a single day. */
const quiet = [
  // Closing itself, not "the sale closes".
  "(?:we|i|shops?|stores?|offices?|studios?|warehouse|business|company|team)(?:['’]ll| will| are| is)?(?: all| both)? (?:clos(?:e|es|ing)|shuts?|shutting)(?! (?:the |our |this )?(?:sale|offer|deal|orders?|list|event))",
  "(?:not|\\p{L}+n['’]t|never|no longer)(?: be)? open",
  "(?:are|am|is|be|we['’]?re|i['’]?m) (?:all )?(?:off|out of (?:the )?office)(?! to(?!\\p{L}))",
  '(?:our|my|the)(?: \\w+)? (?:vacation|holidays?|break|leave|closure|shutdown)(?= (?:is|are|from|runs?|starts?|will|goes)(?!\\p{L})|:| ?\\d)',
  '(?:tak(?:e|ing)|hav(?:e|ing)|on) (?:a |our )?(?:\\w+ )?(?:break|vacation)|time off|shut(?:s|ting)? ?down|off work',
  // No emails.
  '(?:pause|stop|skip|hold)\\w*(?: \\w+){0,3} (?:e-?mails?|mails?|campaigns?|newsletters?|sending|sends)',
  'no (?:\\w+ )?(?:campaigns?|newsletters?|sends?|e-?mails?|mailings?)',
  "(?:don['’]?t|do not) (?:want|need|schedule|plan|make|create|put)(?: to (?:send|have|see|get))? (?:any(?:thing)?|new|e-?mails?|campaigns?|newsletters?)",
  'nothing (?:goes|to go|should go) out',
  '(?:keep|leave)(?!\\p{L})[^.!?\\n]{0,60}(?<!\\p{L})(?:free|empty|quiet|clear)(?! (?:shipping|gifts?|delivery|samples?))',
  // Other languages.
  'keine? (?:e-?mails?|mails?|newsletter|kampagnen?)|schlie(?:ß|ss)en|urlaub',
  "ferm(?:ons|era|erons|eture)|en vacances|(?:pas d['’]|pas de |aucun )(?:e-?mails?|mails?|newsletters?)",
  'chiud(?:iamo|e|eremo)|chiusura|nessuna? (?:e-?mails?|newsletter)|in (?:ferie|vacanza)',
  'cerramos|cerraremos|cierre|(?:sin|ning[uú]n) (?:correos?|e-?mails?)|de vacaciones',
  'geen (?:e-?mails?|mails?|nieuwsbrieven)|op vakantie|sluiten|dicht',
  'fechamos|encerrad[oa]s?|sem e-?mails?|de férias'
].join('|')
const quietWords = new RegExp(`(?<!\\p{L})(?:${quiet})(?!\\p{L})`, 'iu')
const notClosed =
  /(?<!\p{L})(?:not|\p{L}+n['’]t|never|nicht|pas|no longer)(?: (?:be|been|going to be|all))? (?:closed|away|shut|geschlossen|fermés?)(?!\p{L})/iu
/** "When we were closed" is over. */
const past = /(?<!\p{L})(?:were|was) (?:closed|away|shut)(?!\p{L})/iu
/** "Closed on Sundays" and "every Monday" are no stretch of days. */
const weekly =
  /(?<!\p{L})(?:every|each|weekly|always|usually|jeden|chaque|cada|ogni|elke|(?:mon|tues|wednes|thurs|fri|satur|sun)days)(?!\p{L})/iu
const asking =
  /^\s*(?:(?:and|so|but|when|why) )*(?:are|were|is|was|am|did|do|does|should|shall|when)(?!\p{L})[^.!\n]*\?/iu
/** This sentence says that he is closed or wants no emails. */
const says = (sentence: string) =>
  (isClosed(sentence) || quietWords.test(sentence)) &&
  !notClosed.test(sentence) &&
  !past.test(sentence) &&
  !weekly.test(sentence) &&
  !asking.test(sentence)

/** The sentences of a text, each with its own mark. */
const sentencesOf = (text: string) => text.split(/(?<=[.!?])\s|\n/)

// ---- Words between two days -----------------------------------------------

const until =
  "until|till|through|thru|up to|bis(?: zum)?|jusqu['’]au|hasta(?: el)?|fino al|até(?: a?o)?|tot(?: en met)?|t/m"
const to = `${until}|to|-|–|—|au|al|a|ao|à`
/** "3 January to", also "up to and including Sunday". */
const rangeEnd = new RegExp(
  `(?:^|[\\s\\d.]|\\d(?:st|nd|rd|th))(?:${to})(?!\\p{L})(?: and including| including| incl\\.?)?(?: the| den| el| le| il| o)?\\s*(?:\\p{L}{2,12}\\.?,?\\s+)?$`,
  'iu'
)
const untilEnd = new RegExp(
  `(?<!\\p{L})(?:${until})(?!\\p{L})(?: and including)?(?: the)?\\s*(?:\\p{L}{2,12},?\\s+)?$`,
  'iu'
)
const betweenBefore =
  /(?<!\p{L})(?:between|zwischen|entre|tra|fra|tussen)(?: the)?\s*$/iu
const andEnd = /(?<!\p{L})(?:and|und|et|y|e|en)(?: the)?\s*$|&\s*$/iu
/** "Back on", "we open again on": the day after the last closed one. */
const reopens =
  /(?<!\p{L})(?:back|re-?open\w*|return\w*|(?<!not )(?<!n['’]t )open(?:s|ing)?|resum\w*|wieder (?:da|offen|geöffnet)|rouvr\w*|reabr\w*|riapr\w*|weer open)(?!\p{L})(?: (?:open|again|in|the|office|online|work|to|normal|business|as|usual|emails?|sending)){0,4}(?: (?:on|from|by|am|ab|le|el|il|op|em))?(?: the)?\s*(?:\p{L}{2,12},?\s+)?$/iu

/** "Open 3 to 10 January", "closed except 3 to 10 January". */
const except =
  /(?<!\p{L})(?:except(?: for)?|apart from|other than|but not|only (?:send|e-?mails?|mails?|campaigns?)(?: \w+){0,2}|außer|sauf|salvo|excepto|tranne|behalve|exceto)(?: (?:from|on|between|the|for|vom|du|del|dal|van|de))*\s*$/iu

/** Every month and weekday name, and words that say nothing by themselves. */
const small = new Set([
  ...Array.from({ length: 12 }, (_, i) =>
    monthNames(`2027-${String(i + 1).padStart(2, '0')}-01`)
  ).flat(),
  ...languages.flatMap((language) =>
    Array.from({ length: 7 }, (_, i) =>
      (['long', 'short'] as const).map((weekday) =>
        plain(
          new Intl.DateTimeFormat(language, {
            weekday,
            timeZone: 'UTC'
          }).format(Date.UTC(2027, 0, 4 + i))
        ).replace(/\.$/, '')
      )
    ).flat()
  ),
  ...(
    'st nd rd th er it its is was will be from starting start starts begin begins beginning end ending ends on for of the and a an we i are am re ll s m please thanks thank you yes ok okay sure then have has had got haben hat habe until till through thru up to including inclusive incl both day days date dates that thats this next between our so just only also too well as another second one more plus auch aussi también anche ook também again back open opening reopen reopening return returning resume tomorrow today now tonight week weekend month christmas xmas eve new year years boxing ' +
    'vom von ab bis zum zur der die den dem und wir sind ist am im zwischen wieder du au le la les et nous sommes est jusqu entre del de el al y es somos estamos desde hasta dal dalla il lo e siamo fino tra van tot en met het zijn wij om t do da o ao até danke merci gracias grazie bedankt obrigado ja oui sí si'
  ).split(' ')
])
const neutral = (text: string) =>
  (plain(text).match(/[\p{L}\p{M}]+/gu) ?? []).every((word) => small.has(word))

// ---- Days in his text -----------------------------------------------------

type Mention = { start: number; end: number; year: string | null }
const find = (text: string, shape: string): Mention[] =>
  [...text.matchAll(new RegExp(shape, 'giu'))].map((m) => {
    // The last day of a list starts at its own number.
    const start = m.index + (m.groups?.before?.length ?? 0)
    return {
      start,
      end: m.index + m[0].length,
      year: m.groups?.year ?? null
    }
  })

/** Holidays shops close around, by the days people mean with them. */
const named: [string, string[]][] = [
  [
    'christmas(?! eve)(?: day)?|xmas|weihnachten|noël|navidad|natale|kerst(?:mis)?|natal(?!\\p{L})',
    ['12-24', '12-25', '12-26']
  ],
  ['christmas eve|heiligabend', ['12-24']],
  ['boxing day', ['12-26']],
  ["new year['’]?s eve|silvester", ['12-31']],
  [
    "new year(?!['’]?s eve)(?:['’]?s)?(?: day)?|neujahr|nouvel an|año nuevo|capodanno|nieuwjaar|ano novo",
    ['12-31', '01-01', '01-02']
  ]
]

const weekdays = 'sunday monday tuesday wednesday thursday friday saturday'
const weekdayOf = (date: string) => new Date(`${date}T12:00:00Z`).getUTCDay()
/** Monday of the week `date` is in. */
const mondayOf = (date: string) => shiftDay(date, -((weekdayOf(date) + 6) % 7))
const lastOfMonth = (date: string) =>
  shiftDay(`${shiftDay(`${date.slice(0, 7)}-28`, 4).slice(0, 7)}-01`, -1)
const monthShape = (date: string) =>
  `(?:${monthNames(date).map(escaped).join('|')})\\.?`

/** Where he wrote this day; `today` only for the message he sent now. */
function mentions(text: string, date: string, today: string | null) {
  const day = `0?${Number(date.slice(8))}(?:st|nd|rd|th|er|\\.|º|ª|°)?`
  const month = monthShape(date)
  const found: Mention[] = [
    ...writtenDays(text, date),
    // The 10 of "January 3 to 10" and the 25 of "December 24, 25 and 26".
    ...find(
      text,
      `(?<!\\p{L})(?<before>${month}[\\s-]+(?:the )?(?:\\d{1,2}(?:st|nd|rd|th|\\.)?\\s?${between}\\s?){1,6})${day}(?!\\d|\\s?%|[./-]\\d)(?:,? (?<year>20\\d{2})(?!\\d))?`
    ),
    // The 10th of "3 January to the 10th".
    ...find(
      text,
      `(?<before>(?<!\\d)\\d{1,2}(?:st|nd|rd|th|\\.)?[\\s-]*(?:of |de |d['’])?\\s*${month}\\s?(?:${to})(?: the)?\\s?)${day}(?!\\d|\\s?%|[./-]\\d|\\s*\\p{L}{3,}\\s+\\d)`
    ).filter(
      ({ end }) =>
        !/^\s*(?:of |de )?\p{L}/u.test(text.slice(end)) ||
        !small.has(plain(text.slice(end).match(/\p{L}+/u)?.[0] ?? '')) ||
        /^\s*(?:and|please|thanks|so|we|because)(?!\p{L})/iu.test(
          text.slice(end)
        )
    ),
    ...named.flatMap(([words, days]) =>
      days.includes(date.slice(5))
        ? find(text, `(?<!\\p{L})(?:${words})(?!\\p{L})`)
        : []
    )
  ]
  if (date.endsWith('-01'))
    found.push(
      ...find(text, `(?:start|beginning|anfang|début) (?:of |de )?${month}`)
    )
  if (date === lastOfMonth(date))
    found.push(
      ...find(
        text,
        `(?:the )?(?:end|last day|ende|fin|fine) (?:of |de |di )?${month}(?!\\p{L})`
      )
    )
  if (today) {
    const say = (date_: string, words: string) =>
      date === date_ ? find(text, `(?<!\\p{L})(?:${words})(?!\\p{L})`) : []
    const name = weekdays.split(' ')[weekdayOf(date)]!
    found.push(
      ...say(today, 'today|tonight|now'),
      ...say(shiftDay(today, 1), 'tomorrow'),
      ...(date <= shiftDay(today, 6)
        ? find(text, `(?<!\\p{L})(?<!next )${name}(?!\\p{L})(?! next week)`)
        : []),
      ...(mondayOf(date) === shiftDay(mondayOf(today), 7)
        ? find(text, `next ${name}(?!\\p{L})|${name} next week`)
        : [])
    )
  }
  // Nobody writes one day more often than this in one message.
  return found.slice(0, 12)
}

/** "Monday to Friday": the Friday after that Monday, not the next one. */
const followingDay = (text: string, from: string, date: string) =>
  date > from && date <= shiftDay(from, 7)
    ? find(
        text,
        `(?<!\\p{L})${weekdays.split(' ')[weekdayOf(date)]!}(?!\\p{L})`
      )
    : []

const counts: Record<string, number> = {
  a: 1,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  ten: 10
}
/** "For two weeks", "the next 10 days": how many days that is. */
const lengths = (text: string) =>
  [
    ...text.matchAll(
      /(?<!\p{L}|\d)(?<!in )(\d{1,2}|a|one|two|three|four|five|six|seven|ten) (day|week)s?(?!\p{L})/giu
    )
  ].map(
    (m) =>
      (counts[m[1]!.toLowerCase()] ?? Number(m[1])) *
      (m[2]!.toLowerCase() === 'week' ? 7 : 1)
  )

/** "3/1-10/1" and "vom 3. bis 10.1." with both days written out. */
const spread = (text: string) =>
  text
    .normalize('NFC')
    .replace(/(\d{1,2}\/\d{1,2}(?:\/\d{2,4})?)[-–—](?=\d{1,2}\/\d)/g, '$1 – ')
    .replace(
      new RegExp(
        `(?<![\\d./,$€£-])(\\d{1,2})\\.?(\\s?(?:${to})\\s?)(\\d{1,2})([./])(\\d{1,2})(?![\\d%])`,
        'giu'
      ),
      (_, a: string, word: string, b: string, dot: string, m: string) =>
        `${a}${dot}${m}${dot === '.' ? '.' : ''} ${word.trim()} ${b}${dot}${m}`
    )

// ---- The check ------------------------------------------------------------

/** He named the month itself: "closed in August", "all of July and August". */
function wholeMonths(sentence: string, from: string, last: string) {
  if (!from.endsWith('-01') || last !== lastOfMonth(last)) return false
  if (
    /\d|(?<!\p{L})(?:few|some|couple|part|half|first|last|early|late|mid|middle|beginning|end|days?|weeks?|sometimes?)(?!\p{L})/iu.test(
      sentence
    )
  )
    return false
  const same = from.slice(0, 7) === last.slice(0, 7)
  return new RegExp(
    `(?<!\\p{L})(?:in|all|whole|entire|month|during|throughout|for|im|en|em|ad|ganzen?|tout)(?: the)?(?: month)?(?: of| de)? ${monthShape(from)}${
      same
        ? ''
        : `\\s*(?:and|to|until|through|&|-|–|und|et|y|e)\\s*${monthShape(last)}`
    }(?!\\p{L})(?! (?:sale|campaign|launch|drop|collection|newsletter)s?)`,
    'iu'
  ).test(sentence)
}

/** "Next week", "this weekend", "the rest of the month" in what he sent now. */
function spoken(sentence: string, from: string, last: string, today: string) {
  const has = (words: string) =>
    new RegExp(`(?<!\\p{L})(?:${words})(?!\\p{L})`, 'iu').test(sentence)
  const soon = from === today || from === shiftDay(today, 1)
  const monday = mondayOf(today)
  const week = (first: string, starts: boolean) =>
    starts && [4, 5, 6].some((n) => last === shiftDay(first, n))
  const next = shiftDay(monday, 7)
  const saturday = has('next weekend')
    ? shiftDay(next, 5)
    : has('(?:this|the|over the) weekend')
      ? shiftDay(monday, 5)
      : null
  const nextMonth = shiftDay(lastOfMonth(today), 1)
  return (
    (has('this week(?! ?end)|rest of the week') &&
      week(monday, soon || from === monday)) ||
    (has('next week(?! ?end)') && week(next, from === next)) ||
    (saturday !== null &&
      last === shiftDay(saturday, 1) &&
      (from === saturday || from === shiftDay(saturday, -1))) ||
    (has('next month') &&
      from === nextMonth &&
      last === lastOfMonth(nextMonth)) ||
    (has('(?:this|rest of the) month') &&
      soon &&
      last === lastOfMonth(today)) ||
    // "For the next two weeks", from today or tomorrow.
    (soon &&
      !/(?<!\p{L})(?:from|starting|on)(?!\p{L})/iu.test(sentence) &&
      lengths(sentence).some(
        (n) => last === shiftDay(today, n) || last === shiftDay(from, n - 1)
      ))
  )
}

/** Only the words of these two days and the range between them. */
function joined(text: string, a: Mention, b: Mention, from: string) {
  if (b.start <= a.start || b.start - a.start > 90) return false
  const gap = text.slice(a.start, b.start)
  const [year, month, day] = from.split('-').map(Number)
  return (
    neutral(gap) &&
    (gap.match(/\d+/g) ?? []).every((n) =>
      [year, month, day, year! % 100].includes(Number(n))
    )
  )
}

function wrote(
  text: string,
  { from, to: last }: ClosedOffer,
  { today, now, fresh }: { today: string; now: boolean; fresh: string }
) {
  const relative = now ? today : null
  // Without a year he means the next time the last day comes.
  const next = last < shiftDay(today, 365)
  const rightYears = (...days: [Mention, string][]) => {
    const years = days.filter(([m]) => m.year)
    return years.length
      ? years.every(([m, date]) => m.year === date.slice(0, 4))
      : next
  }
  /** The sentences with the days say it, or say nothing else beside them. */
  const told = (...days: Mention[]) => {
    const own = [
      ...new Set(
        days.map((day) => {
          const sentence = sentenceOf(text, day)
          const end = text.indexOf(sentence) + sentence.length
          // A question about closed days asks for nothing to be saved.
          return text[end] === '?' ? `${sentence}?` : sentence
        })
      )
    ]
    if (!own.every((s) => says(s) || neutral(s))) return false
    if (own.some(says)) return true
    let rest = text
    for (const sentence of own) rest = rest.replace(sentence, '\n')
    return sentencesOf(rest).some(says)
  }
  const before = (m: Mention) => text.slice(Math.max(0, m.start - 80), m.start)
  const all = (date: string) => mentions(text, date, relative)
  const firsts = all(from).filter(
    (m) => !reopens.test(before(m)) && !except.test(before(m))
  )
  const lasts = [...all(last), ...(now ? followingDay(text, from, last) : [])]
  const closing = lasts.filter(
    (m) => !reopens.test(before(m)) && !except.test(before(m))
  )
  const sentences = sentencesOf(text).filter(says)

  if (from === last)
    return closing.some(
      (m) =>
        told(m) &&
        rightYears([m, from]) &&
        // One end of a longer stretch is not the day he is closed.
        !rangeEnd.test(before(m)) &&
        !new RegExp(
          `^[^\\n.!?]{0,24}?(?<=[\\s\\d.])(?:${to})\\s?(?:the )?\\d`,
          'iu'
        ).test(text.slice(m.start))
    )
  // "3 to 10 January", "between 3 and 10 January".
  if (
    firsts.some((a) =>
      closing.some((b) => {
        if (!joined(text, a, b, from)) return false
        const gap = text.slice(a.start, b.start)
        return (
          (rangeEnd.test(gap) ||
            (betweenBefore.test(before(a)) && andEnd.test(gap))) &&
          told(a, b) &&
          rightYears([a, from], [b, last])
        )
      })
    )
  )
    return true
  // "Closed from 3 January, back on the 11th".
  if (
    firsts.some((a) =>
      all(shiftDay(last, 1)).some(
        (b) =>
          joined(text, a, b, from) &&
          reopens.test(text.slice(a.start, b.start)) &&
          told(a, b) &&
          rightYears([a, from], [b, shiftDay(last, 1)])
      )
    )
  )
    return true
  // "24, 25 and 26 December": each day by itself.
  const days: string[] = []
  for (let day = from; day <= last && days.length < 15; day = shiftDay(day, 1))
    days.push(day)
  if (
    days.length < 15 &&
    days.every((date) =>
      all(date).some((m) => told(m) && rightYears([m, date]))
    )
  )
    return true
  // "Closed until 10 January" starts now, when he names no other start.
  if (
    now &&
    from === today &&
    closing.some((m) => {
      const start = sentenceOf(text, m).trimStart()
      const lead = start.slice(0, start.search(/\d/) + 1 || undefined)
      return (
        untilEnd.test(before(m)) &&
        !/(?<!\p{L})(?:from|starting|since|vom|ab|du|del|dal|desde)(?!\p{L})/iu.test(
          lead
        ) &&
        !/\d/.test(sentencesOf(before(m)).at(-1)!) &&
        told(m) &&
        rightYears([m, last])
      )
    })
  )
    return true
  // "Closed for two weeks from 3 January", "the week of 4 January".
  if (
    firsts.some((m) => {
      const sentence = sentenceOf(text, m)
      return (
        told(m) &&
        rightYears([m, from]) &&
        (lengths(sentence).some(
          (n) => last === shiftDay(from, n - 1) || last === shiftDay(from, n)
        ) ||
          (/week (?:of|from|starting|commencing)(?: the| \p{L}+day,?)?\s*$/iu.test(
            before(m)
          ) &&
            [4, 5, 6].some((n) => last === shiftDay(from, n))))
      )
    })
  )
    return true
  if (
    now &&
    sentencesOf(fresh)
      .filter(says)
      .some((sentence) => spoken(sentence, from, last, today))
  )
    return true
  return sentences.some(
    (sentence) =>
      next &&
      (wholeMonths(sentence, from, last) ||
        // Said in the middle of that month.
        (from === today &&
          wholeMonths(sentence, `${from.slice(0, 7)}-01`, last)))
  )
}

const freshWords =
  /(?<!\p{L})(?:today|tonight|now|tomorrow|(?:sun|mon|tues|wednes|thurs|fri|satur)day)(?!\p{L})/giu
const usable = (heard: ClosedHeard | undefined, today: string) => {
  const days = closedOfferSchema.safeParse(heard)
  if (!days.success) return null
  const { from, to: last } = days.data
  return from <= last && last <= shiftDay(from, closedSpan) && last >= today
    ? days.data
    : null
}

/** What the model heard as a button to show; null when it does not hold. */
export function closedOffer(
  heard: ClosedHeard | undefined,
  said: Said
): ClosedOffer | null {
  const days = usable(heard, said.today)
  if (!days) return null
  const latest = said.messages.length - 1
  const own = said.messages.some((message, i) => {
    const fresh = spread(message)
    const when = { today: said.today, now: said.now && i === latest, fresh }
    if (wrote(fresh, days, when)) return true
    // His answer to "which days?" counts with the message before it, whose
    // "tomorrow" was another day.
    const earlier = said.messages[i - 1]?.replace(freshWords, '…')
    return !!earlier && wrote(`${spread(earlier)}\n${fresh}`, days, when)
  })
  return own ? days : null
}

/**
 * GROS heard closed days but code could not find them in his words: he gets
 * the way to write them, so he is never left without a way to save them.
 */
export function closedHelp(heard: ClosedHeard | undefined, said: Said) {
  return (
    !!usable(heard, said.today) &&
    !closedOffer(heard, said) &&
    said.messages.slice(-2).some((message) => sentencesOf(message).some(says))
  )
}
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
