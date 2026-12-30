import { shiftDay } from '@/features/holidays/closed-days'
import { escaped, isClosed, languages, monthNames, plain } from './date-offer'

/**
 * GROS-SMART-011: which stretches of days the owner wrote that he is closed.
 * His text is read into words with a meaning (a day, a month, "to", "back
 * on") and only fixed patterns of those make a stretch. The days the model
 * heard are not used here, so they can't pull two closures into one.
 */
export type Stretch = readonly [from: string, to: string]

// ---- Days -----------------------------------------------------------------

const iso = (year: number, month: number, day: number) => {
  const date = new Date(Date.UTC(year, month - 1, day, 12))
  return date.getUTCMonth() === month - 1 && date.getUTCDate() === day
    ? date.toISOString().slice(0, 10)
    : null
}
const yearOf = (date: string) => Number(date.slice(0, 4))
const weekdayOf = (date: string) => new Date(`${date}T12:00:00Z`).getUTCDay()
/** Monday of the week `date` is in. */
const mondayOf = (date: string) => shiftDay(date, -((weekdayOf(date) + 6) % 7))
const lastOfMonth = (date: string) =>
  shiftDay(`${shiftDay(`${date.slice(0, 7)}-28`, 4).slice(0, 7)}-01`, -1)
/** This day and month on or after `date`; 29 February can take years. */
const onOrAfter = (month: number, day: number, date: string) =>
  [0, 1, 2, 3, 4]
    .map((n) => iso(yearOf(date) + n, month, day))
    .find((found) => found && found >= date) ?? null
const onOrBefore = (month: number, day: number, date: string) =>
  [0, 1, 2, 3, 4]
    .map((n) => iso(yearOf(date) - n, month, day))
    .find((found) => found && found <= date) ?? null
/** The first "11th" on or after `date`. */
const dayAfter = (day: number, date: string) =>
  Array.from({ length: 62 }, (_, n) => shiftDay(date, n)).find(
    (found) => Number(found.slice(8)) === day
  ) ?? null
const weekdayAfter = (n: number, date: string) =>
  shiftDay(date, (n - weekdayOf(date) + 7) % 7)

// ---- Words with a meaning -------------------------------------------------

/** What a part of a sentence is about; set by `judge`. */
type State = 'closed' | 'back' | 'other'
type Token = {
  w: string
  /** Where it stands in its sentence. */
  p?: number
  state?: State
  /** Its part has a word this file does not know; `why`: only a reason. */
  unsure?: boolean | 'why'
} & (
  | { is: 'day'; n: number; ordinal: boolean }
  | { is: 'month'; m: number; english: boolean }
  | { is: 'year'; y: number }
  /** Numbers only: the first and the second one, and the year. */
  | { is: 'date'; a: number; b: number; y: number | null; dayFirst: boolean }
  | { is: 'named'; days: [number, number][] }
  | { is: 'weekday'; n: number; next: boolean }
  | { is: 'near'; plus: number }
  | { is: 'length'; days: number | null }
  | { is: 'period'; which: string; unit: string }
  /** "The end of the year". */
  | { is: 'endof'; next: boolean; unit: string }
  | {
      is:
        | 'edge'
        | 'weekof'
        | 'weekly'
        | 'until'
        | 'to'
        | 'between'
        | 'and'
        | 'comma'
        | 'but'
        | 'from'
        | 'for'
        | 'in'
        | 'back'
        | 'reopens'
        | 'except'
        | 'aside'
        | 'beside'
        | 'closed'
        | 'part'
        | 'skip'
        | 'link'
        | 'word'
    }
)
type Kind = Token['is']

const any = (words: Iterable<string>) =>
  [...words]
    .sort((a, b) => b.length - a.length)
    .map(escaped)
    .join('|')

const months = new Map<string, { m: number; english: boolean }>()
for (let m = 1; m <= 12; m++) {
  const date = `2027-${String(m).padStart(2, '0')}-01`
  const english = plain(
    new Intl.DateTimeFormat('en-GB', { month: 'long' }).format(
      new Date(`${date}T12:00:00Z`)
    )
  )
  for (const name of [...monthNames(date), english, english.slice(0, 3)])
    if (!months.has(name))
      months.set(name, {
        m,
        english: name === english || english.slice(0, name.length) === name
      })
}
months.set('sept', { m: 9, english: true })

const weekdays = new Map<string, number>(
  languages.flatMap((language) =>
    Array.from({ length: 7 }, (_, n): [string, number] => [
      plain(
        new Intl.DateTimeFormat(language, {
          weekday: 'long',
          timeZone: 'UTC'
        }).format(Date.UTC(2027, 0, 3 + n))
      ),
      n
    ])
  )
)
'sun mon tue wed thu fri sat'
  .split(' ')
  .forEach((name, n) => weekdays.set(name, n))
for (const [name, n] of [
  ['tues', 2],
  ['thur', 4],
  ['thurs', 4]
] as const)
  weekdays.set(name, n)

const month = any(months.keys())
const weekday = any(weekdays.keys())
const numbers: Record<string, number> = {
  a: 1,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10
}

/** Holidays shops close around, by the days people mean with them. */
const holidays: [string, [number, number][]][] = [
  ['christmas eve|xmas eve|heiligabend|nochebuena', [[12, 24]]],
  ['boxing day', [[12, 26]]],
  [
    'christmas(?: day)?|xmas|weihnachten|noël|navidad|natale|kerst(?:mis)?|natal',
    [
      [12, 24],
      [12, 25],
      [12, 26]
    ]
  ],
  ["new year'?s eve|silvester|nochevieja", [[12, 31]]],
  [
    "new year(?:'?s)?(?: day)?|neujahr|nouvel an|año nuevo|capodanno|nieuwjaar|ano novo",
    [
      [1, 1],
      [12, 31],
      [1, 2]
    ]
  ]
]

const mails =
  '(?:e-?mails?|mails?|campaigns?|newsletters?|mailings?|sends|sendings?)'
/** Things with their own days, which are not days he is closed. */
const topics =
  'sales?|launch|offer|deal|promo\\p{L}*|drop|collection|event|newsletter|webinar|party|fair|release|giveaway|deliver(?:y|ies)|shipping|orders|restock|anniversary|birthday'

const until =
  "(?:all the way |right )?(?:through|thru|up)(?: to| until| till)|until|till|til|through|thru|bis(?: einschließlich| inklusive)?(?: zum)?|jusqu'au|jusqu'à|hasta(?: el)?|fino al?|até(?: a?o)?|tot(?: en met)?|t/m"
const again =
  '(?: (?:open|again|in|the|office|online|work|to|normal|business|as|usual|e-?mails?|sending|up|full|for)){0,4}'

const end = '(?![\\p{L}\\p{M}\\d])'
const rules: [string, (m: RegExpExecArray) => Token | null][] = [
  [
    `(?:at|um) \\d{1,2}(?![\\d/.])(?! ?(?:${month})${end})`,
    (m) => ({ is: 'word', w: m[0] })
  ],
  // "20% off until 10 January", "plan 4 emails between 3 and 20 January" and
  // "our sale is on 4 January": the days after it are about that.
  [
    `(?:[$€£]\\s?\\d[\\d.,]*|\\d[\\d.,]*(?:\\s?(?:[%€$£]|percent|prozent))?) (?:off|discount|rabatt)${end}|free (?:shipping|delivery|gifts?)${end}`,
    (m) => ({ is: 'aside', w: m[0] })
  ],
  [
    `(?<!(?:not|n't|never)(?: \\p{L}+){0,3} )(?:plan|make|create|schedule|write|prepare|send)(?: me| us)?(?: (?:\\d{1,2}|${any(Object.keys(numbers))}|some|the|an|my|our|new|few|more)){0,3} (?:\\p{L}+ )?${mails}${end}`,
    (m) => ({ is: 'aside', w: m[0] })
  ],
  [
    `(?<!(?:not|n't|never)(?: \\p{L}+){0,2} )(?:send|move|schedule|put|start|launch) (?:it|them|this|that|these|those)${end}`,
    (m) => ({ is: 'aside', w: m[0] })
  ],
  // "Sale 11 to 20 January".
  [
    `(?<!(?:for|to|of|during|at|with|no|about|the|our|a|an) )(?:${topics})(?=:? (?:(?:from|on|between) )?(?:the )?(?:\\d|(?:${month}|${weekday})${end}))`,
    (m) => ({ is: 'aside', w: m[0] })
  ],
  // "We moved the holiday from 5 to 8 January" is no stretch.
  [
    `(?:mov(?:e|ed|ing)|shift(?:ed)?|chang(?:e|ed)|postponed?|rescheduled?|push(?:ed)?)(?: (?!(?:from|to) )\\p{L}+){0,4}(?= (?:from|to)${end})`,
    (m) => ({ is: 'aside', w: m[0] })
  ],
  [
    `(?<!(?:for|to|of|during|at|with|no|about) )(?:(?:(?:our|the|my|a|an|new|next) )+(?:\\p{L}+ ){0,2}?(?:${topics})${end}|(?<!(?:closed|shut|away|off|out) (?:for|at|during) (?:\\p{L}+ ){1,3})(?:${topics}) (?:is|are|on|from|until|starts?|ends?|runs?|goes)${end})`,
    (m) => ({ is: 'aside', w: m[0] })
  ],
  // Prices, percents and times are no days.
  [
    `[$€£]\\s?\\d[\\d.,]*|\\d[\\d.,]*\\s?(?:[%€$£]|(?:percent|prozent|am|pm|uhr|h|people|orders|customers)${end})|\\d{1,2}:\\d{2}`,
    (m) => ({ is: 'word', w: m[0] })
  ],
  [
    '(20\\d{2})[-./](\\d{1,2})[-./](\\d{1,2})(?!\\d)',
    (m) => ({
      is: 'date',
      w: m[0],
      a: Number(m[3]),
      b: Number(m[2]),
      y: Number(m[1]),
      dayFirst: true
    })
  ],
  [
    '(\\d{1,2})(?:/(\\d{1,2})(?:/(20\\d{2}|\\d{2}))?|-(\\d{1,2})-(20\\d{2}))(?![\\d/])',
    (m) => ({
      is: 'date',
      w: m[0],
      a: Number(m[1]),
      b: Number(m[2] ?? m[4]),
      y: (m[3] ?? m[5]) ? 2000 + (Number(m[3] ?? m[5]) % 100) : null,
      dayFirst: false
    })
  ],
  // With dots only day first, and closed by a dot: "14.3" can be a price.
  [
    '(\\d{1,2})\\. ?(\\d{1,2})\\.(?: ?(20\\d{2}|\\d{2})(?![\\d.]))?',
    (m) => ({
      is: 'date',
      w: m[0],
      a: Number(m[1]),
      b: Number(m[2]),
      y: m[3] ? 2000 + (Number(m[3]) % 100) : null,
      dayFirst: true
    })
  ],
  [
    "(?:20|')(\\d{2})(?!\\d)",
    (m) => ({ is: 'year', w: m[0], y: 2000 + Number(m[1]) })
  ],
  [
    `(?:(today|tonight|heute|aujourd'hui|hoy|oggi|vandaag|hoje)|((?:the )?day after tomorrow|übermorgen)|tomorrow|(?<!guten )morgen|demain|mañana|domani|amanhã)${end}`,
    (m) => ({ is: 'near', w: m[0], plus: m[1] ? 0 : m[2] ? 2 : 1 })
  ],
  // "The 2nd week of January", "Black Friday" are not the 2nd or a Friday.
  [
    `\\d{1,2}(?:st|nd|rd|th) (?:(?:week(?:end)?|${weekday})s?${end}|(?=weekend))|week \\d{1,2}(?!\\d)|(?:black|good|cyber|easter|giving|small business) (?:${weekday})${end}`,
    (m) => ({ is: 'part', w: m[0] })
  ],
  // "In two weeks" is when, not how long.
  [
    `(?:\\d{1,2}|${any(Object.keys(numbers))}) (?:days?|weeks?|months?) from (?:now|today)${end}|(?:in|within|after) (?:\\d{1,2}|${any(Object.keys(numbers))}|few|couple of|several) (?:days?|weeks?|months?)${end}`,
    (m) => ({ is: 'part', w: m[0] })
  ],
  [
    `(?:the )?(?:whole |entire |full )?(?:next |following |coming )?(?:(\\d{1,2})|(${any(Object.keys(numbers))})|a few|few|a couple of|couple of|several|some) (?:more |full |whole )?(day|week|month)s?${end}`,
    (m) => {
      const n = m[1] ? Number(m[1]) : m[2] ? numbers[m[2]]! : null
      return {
        is: 'length',
        w: m[0],
        days:
          n === null || m[3] === 'month' ? null : n * (m[3] === 'week' ? 7 : 1)
      }
    }
  ],
  [
    `(?:the )?week (?:of|from|starting|commencing|beginning)${end}|w/?c${end}`,
    (m) => ({ is: 'weekof', w: m[0] })
  ],
  [
    `(?:the )?(next|this|the rest of the|rest of the|the rest of this|rest of this|over the|on the|the) (weekend|week|month)${end}(?! of)`,
    (m) =>
      /^(?:over|on|the$)/.test(m[1]!) && m[2] !== 'weekend'
        ? { is: 'word', w: m[0] }
        : {
            is: 'period',
            w: m[0],
            which: m[1] === 'next' ? 'next' : /rest/.test(m[1]!) ? 'rest' : '',
            unit: m[2]!
          }
  ],
  [
    `(?:(?:die |la )?(?:(?:nächste[nr]?|kommende[nr]?) woche|semaine prochaine|próxima semana|semana que (?:viene|vem)|prossima settimana|settimana prossima)|volgende week)${end}`,
    (m) => ({ is: 'period', w: m[0], which: 'next', unit: 'week' })
  ],
  [
    `(?:(?:den |le |el |il |o )?(?:(?:nächsten|kommenden) monat|mois prochain|próximo m[eê]s|m[eê]s que (?:viene|vem)|prossimo mese|mese prossimo)|volgende maand)${end}`,
    (m) => ({ is: 'period', w: m[0], which: 'next', unit: 'month' })
  ],
  [
    `(?:the )?rest of (?:the|this) year${end}`,
    (m) => ({ is: 'period', w: m[0], which: 'rest', unit: 'year' })
  ],
  [
    `(?:the )?end of (?:the |this |(next ))?(week|month|year)${end}|(?<=(?:until|till|til) )next (year)${end}`,
    (m) => ({ is: 'endof', w: m[0], next: !!m[1], unit: m[2] ?? m[3]! })
  ],
  [
    `(?:the )?(end|last day|ende|fin|fine|einde|start|beginning|first day|anfang|début|inizio|begin) (?:of |von |de |di |del |d'|van )?(?=(?:${month})${end})`,
    (m) => ({ is: 'edge', w: m[1]! })
  ],
  // "Our Christmas holidays are 3 to 10 January": the days follow.
  [
    `(?:christmas|xmas|new year'?s?|winter|summer) (?:holidays?|break|vacation|leave|closure|shutdown)(?=:? (?:(?:is|are|from|between|starts?|on) )*(?:the )?\\d)`,
    (m) => ({ is: 'closed', w: m[0] })
  ],
  ...holidays.map(([words, days]): (typeof rules)[number] => [
    `(?:${words})${end}`,
    (m) => ({ is: 'named', w: m[0], days })
  ]),
  [
    `(?:(?:every|each|jeden|jede|chaque|cada|ogni|elke|varje|hver|każdy|každý)(?: (?:other|second|first|last))* (?:${weekday}|week(?:end|day)?|morning|evening|afternoon|night)s?|every (?:other|second)|weekly|(?:sun|mon|tues|wednes|thurs|fri|satur)days|weekends|(?:montag|dienstag|mittwoch|donnerstag|freitag|samstag|sonntag|sonnabend)s|les (?:${weekday})s)${end}`,
    (m) => ({ is: 'weekly', w: m[0] })
  ],
  [
    `(next )?(?:(${weekday})${end})\\.?`,
    (m) => ({
      is: 'weekday',
      w: m[0],
      n: weekdays.get(m[2]!)!,
      next: !!m[1]
    })
  ],
  [
    `(${month})${end}\\.?`,
    (m) => ({ is: 'month', w: m[1]!, ...months.get(m[1]!)! })
  ],
  [
    `(\\d{1,2})(st|nd|rd|th|er|ème|e|\\.|º|ª|°)?(?![\\p{L}\\d])`,
    (m) => ({ is: 'day', w: m[0], n: Number(m[1]), ordinal: !!m[2] })
  ],
  [
    `(?:except(?: for)?|apart from|other than|but not|only (?:send|e-?mails?|mails?|campaigns?)(?: \\p{L}+){0,2}|not(?= (?:on |the |from )*(?:\\d|${weekday}))|außer|sauf|salvo|excepto|tranne|behalve|exceto)${end}`,
    (m) => ({ is: 'except', w: m[0] })
  ],
  [
    `(?:instead of(?: (?:being )?closed)?(?: from)?|before|after|nach|vor|avant|après|antes de|después de|prima di|dopo)${end}`,
    (m) => ({ is: 'beside', w: m[0] })
  ],
  [
    `(?:${until}) (?:(?:we|i|the shop|the store)(?:'re| are| am)? )?(?:back|re-?open\\w*|open|return\\w*)${end}${again}${end}`,
    (m) => ({ is: 'back', w: m[0] })
  ],
  // "6 January is fine", "the 11th is our first working day".
  [
    `(?:(?:is|are) (?:ok|okay|fine|good)|first (?:working |business |open )?day(?: back| open)?(?! (?:of|closed|off))|(?:we|i) start)${end}`,
    (m) => ({ is: 'back', w: m[0] })
  ],
  [
    `(?:that day (?:we|i)(?:'re| are| am) (?:open|back)|(?:we(?:'re| are) )?(?:open|back)(?: again)? (?:on )?(?:that|the same) day)${end}`,
    (m) => ({ is: 'reopens', w: m[0] })
  ],
  // "10 January, when we open again": that day he is open.
  [
    `(?:which is |that is |that's )?when (?:we|i|the (?:shop|store))(?:'re|'m|'ll| are| am| will)?(?: be)? (?:re-?open\\w*|open\\w*|back|return\\w*)${end}(?: again)?`,
    (m) => ({ is: 'reopens', w: m[0] })
  ],
  [
    `(?:(?:(?:come|comes|coming|get|getting) )?back|re-?open\\w*|return\\w*|(?<!not )(?<!not be )(?<!n't )(?<!n't be )(?<!never )(?<!longer )open(?:s|ing)?|resum\\w*|restart\\w*|start again|(?:we|i) (?:do )?work(?! on)|wieder (?:da|offen|geöffnet|auf|zurück)|geöffnet|öffnen|zurück|ouverts?|ouvrons|rouvr\\w*|réouv\\w*|réouverture|retour|reprise|reprenons|reabr\\w*|reapertura|volvemos|abrimos|riapr\\w*|riapertura|torniamo|abiert[oa]s?|abert[oa]s?|apert[oi]|voltamos|weer open|terug)${end}${again}${end}`,
    (m) => ({ is: 'back', w: m[0] })
  ],
  [
    `(?:between|b/w|zwischen|entre|tra|fra|tussen)${end}`,
    (m) => ({ is: 'between', w: m[0] })
  ],
  [
    `(?:${until})${end}(?: and including| including| incl\\.?)?`,
    (m) => ({ is: 'until', w: m[0] })
  ],
  [
    `(?:and |, ?)?(?:ending|ends|finishing)${end}(?: on)?`,
    (m) => ({ is: 'to', w: m[0] })
  ],
  [`(?:to|au|al|ao|a|à)${end}|[-–—]`, (m) => ({ is: 'to', w: m[0] })],
  [
    `(?:from|since|starting|beginning|starts|begins|as of|ab|vom|von|du|dès|del|dal|desde|van|vanaf)${end}(?: (?:on|the))?`,
    (m) => ({ is: 'from', w: m[0] })
  ],
  [
    `(?:and|und|et|y|e|en|och|og|also|plus|as well as|sowie)${end}|[&+]`,
    (m) => ({ is: 'and', w: m[0] })
  ],
  ["dall'", (m) => ({ is: 'from', w: m[0] })],
  ["all'", (m) => ({ is: 'to', w: m[0] })],
  ["l'(?=\\d)", (m) => ({ is: 'skip', w: m[0] })],
  [`for${end}`, (m) => ({ is: 'for', w: m[0] })],
  [
    `(?:(?:in|during|throughout|for) )?(?:all|whole|entire|the whole|the entire)(?: of)?(?: the)?(?: month)?(?: of)?${end}|(?:in|during|throughout|the month of|month of|im|em|ad|ganzen?|den ganzen|tout)(?: the)?${end}`,
    (m) => ({ is: 'in', w: m[0] })
  ],
  [
    `(?:part|half|first|last|early|late|mid|middle|one|single|once|sometimes?|weekend)${end}`,
    (m) => ({ is: 'part', w: m[0] })
  ],
  // After one of these the days are about being closed again.
  [
    `(?:closed?|closes|closing|shuts?|shutting|away|off|no|not|don't|vacation|holidays?|geschlossen|fermés?|fermée?s?|cerrad[oa]s?|chius[oiae]|gesloten|fechad[oa]s?)${end}`,
    (m) => ({ is: 'closed', w: m[0] })
  ],
  [
    `(?:the|of|on|de|den|dem|der|le|la|el|il|lo|o|os|am|zum|op|day|date|days|dia|día|tag|jour|giorno|inclusive|including|incl|both|now)${end}\\.?`,
    (m) => ({ is: 'skip', w: m[0] })
  ],
  // What stands between "3 January" and "back on the 11th".
  [
    `(?:we|i|then|so|will|be|are|is|am|'re|'ll|'m|wir|sind|nous|sommes)${end}`,
    (m) => ({ is: 'link', w: m[0] })
  ],
  // A new part of the sentence starts here.
  [
    `(?:but|because|(?<!a )while|puis|danach|luego|después(?! de)|poi|toen|depois|can|could|please|pls|aber|dann|weil|bitte|mais|donc|pero|así que|ma|quindi|maar|dus|mas|então)${end}`,
    (m) => ({ is: 'but', w: m[0] })
  ],
  ['[,;]', (m) => ({ is: 'comma', w: m[0] })],
  ["[\\p{L}\\p{M}\\d']+", (m) => ({ is: 'word', w: m[0] })]
]
const lexer = rules.map(
  ([shape, make]) =>
    [new RegExp(`(?<![\\p{L}\\p{M}\\d])(?:${shape})`, 'uy'), make] as const
)
// These may follow a letter or a number directly: "3-10", "3rd,", "we're".
const tight = /[-–—,;&+]|'(?:re|ll|m)(?!\p{L})/uy

function words(sentence: string): Token[] {
  const tokens: Token[] = []
  for (let at = 0; at < sentence.length;) {
    tight.lastIndex = at
    const mark = tight.exec(sentence)?.[0]
    if (mark) {
      tokens.push({
        p: at,
        is: /[-–—]/.test(mark)
          ? 'to'
          : /[,;]/.test(mark)
            ? 'comma'
            : /[&+]/.test(mark)
              ? 'and'
              : 'link',
        w: mark
      })
      at += mark.length
      continue
    }
    let next = at + 1
    for (const [shape, make] of lexer) {
      shape.lastIndex = at
      const found = shape.exec(sentence)
      const token = found && make(found)
      if (!token) continue
      tokens.push({ ...token, p: at })
      next = at + found[0].length
      break
    }
    at = next
  }
  return tokens
}

// ---- From words to stretches ----------------------------------------------

type Ref = { at: number; next: number } & (
  | {
      kind: 'date'
      d: number
      m: number | null
      y: number | null
      ordinal: boolean
      monthFirst: boolean
      /** The month is of the day before it: "3 January to the 10th". */
      later?: boolean
      /** "The end of January", which is no single day. */
      edge?: boolean
      /** A number before other words: "10 people". */
      loose: boolean
    }
  | {
      kind: 'weekday'
      n: number
      /** "Next Friday": this one or the one of next week. */
      either: boolean
      nextWeek: boolean
    }
  | { kind: 'fixed'; dates: string[] }
  | { kind: 'named'; days: [number, number][] }
)
type Item = {
  pairs: Stretch[]
  /** Days he is open; `beside`: days that are about something else. */
  open: 'back' | 'except' | 'beside' | null
  /** "From 3 January" without an end. */
  start: boolean
  single: boolean
  whole: boolean
  at: number
  next: number
}

function stretchesOf(
  tokens: Token[],
  {
    today,
    now,
    dayFirst,
    begun
  }: {
    today: string
    now: boolean
    dayFirst: boolean
    /** A sentence before it says from which day: "until" is not from today. */
    begun: boolean
  }
): { closed: Stretch[]; opened: Stretch[] } {
  const none = { closed: [], opened: [] }
  if (tokens.some((t) => t.is === 'weekly')) return none
  const is = (i: number, ...kinds: Kind[]) =>
    i >= 0 && i < tokens.length && kinds.includes(tokens[i]!.is)
  const past = (i: number, ...kinds: Kind[]) => {
    while (is(i, ...kinds)) i++
    return i
  }
  const inNextWeek = tokens.some(
    (t) =>
      t.is === 'period' &&
      t.which === 'next' &&
      t.unit === 'week' &&
      // "Closed on Friday, back next week".
      t.state !== 'back'
  )

  const withYear = (i: number): [number | null, number] => {
    const at = past(i, 'comma', 'skip')
    const t = tokens[at]
    return t?.is === 'year' ? [t.y, at + 1] : [null, i]
  }
  function refAt(from: number): Ref | null {
    const i = past(from, 'skip')
    const t = tokens[i]
    if (!t) return null
    const base = {
      kind: 'date',
      at: from,
      ordinal: true,
      loose: false
    } as const
    switch (t.is) {
      case 'weekday': {
        const date = refAt(past(i + 1, 'comma'))
        if (date?.kind === 'date' && (date.m || is(i + 1, 'day', 'skip')))
          return { ...date, at: from }
        return {
          kind: 'weekday',
          at: from,
          next: i + 1,
          n: t.n,
          either: t.next && !inNextWeek,
          nextWeek: t.next || inNextWeek
        }
      }
      case 'day': {
        const at = past(i + 1, 'skip')
        const m = tokens[at]
        const [y, next] = withYear(m?.is === 'month' ? at + 1 : i + 1)
        return m?.is === 'month'
          ? { ...base, d: t.n, m: m.m, y, monthFirst: false, next }
          : {
              ...base,
              d: t.n,
              m: null,
              y: null,
              ordinal: t.ordinal || is(i - 1, 'skip'),
              monthFirst: false,
              loose: is(i + 1, 'word', 'part', 'length', 'link'),
              next: i + 1
            }
      }
      case 'month': {
        const at = past(i + 1, 'skip')
        const d = tokens[at]
        // Only English puts the month first: "we are out 3 to 10 January".
        if (!t.english || d?.is !== 'day' || is(at + 1, 'month')) return null
        const [y, next] = withYear(at + 1)
        return { ...base, d: d.n, m: t.m, y, monthFirst: true, next }
      }
      case 'edge': {
        const m = tokens[i + 1]
        if (m?.is !== 'month') return null
        const [y, next] = withYear(i + 2)
        const last = /^(?:end|last|fin|einde)/.test(t.w)
        const year = y ?? yearOf(onOrAfter(m.m, 28, today)!)
        const first = iso(year, m.m, 1)!
        return {
          ...base,
          edge: !/day/.test(t.w),
          d: last ? Number(lastOfMonth(first).slice(8)) : 1,
          m: m.m,
          y,
          monthFirst: false,
          next
        }
      }
      case 'date': {
        const [d, m] = t.dayFirst || dayFirst ? [t.a, t.b] : [t.b, t.a]
        return m >= 1 && m <= 12
          ? { ...base, d, m, y: t.y, monthFirst: false, next: i + 1 }
          : null
      }
      case 'named':
        return { kind: 'named', at: from, next: i + 1, days: t.days }
      case 'near':
        return {
          kind: 'fixed',
          at: from,
          next: i + 1,
          dates: now ? [shiftDay(today, t.plus)] : []
        }
      case 'endof':
        return {
          kind: 'fixed',
          at: from,
          next: i + 1,
          dates: now ? endOf(t.unit, t.next) : []
        }
      default:
        return null
    }
  }

  // Every day he names, and the month a bare number belongs to.
  const refs: Ref[] = []
  for (let i = 0; i < tokens.length;) {
    const ref = is(i, 'skip') ? null : refAt(i)
    if (ref) refs.push(ref)
    i = ref ? ref.next : i + 1
  }
  // No one closes on 40 days in one sentence.
  if (refs.length > 40) return none
  const joints = refs
    .slice(1)
    .map((ref, i) => tokens.slice(refs[i]!.next, ref.at))
  const linked = (i: number, ...more: Kind[]) =>
    joints[i]?.every((t) =>
      ['to', 'until', 'and', 'comma', 'skip', 'from', ...more].includes(t.is)
    ) ?? false
  const ranged = (i: number) =>
    linked(i) && joints[i]!.some((t) => t.is === 'to' || t.is === 'until')
  const monthOf = (ref: Ref) => (ref.kind === 'date' ? ref.m : null)
  const own = refs.map((ref) => (ref.kind === 'date' ? ref.m : null))
  refs.forEach((ref, i) => {
    if (ref.kind !== 'date' || ref.m) return
    const right = () => {
      for (let j = i; linked(j); j++) {
        const other = refs[j + 1]!
        if (other.kind !== 'date' || (own[j + 1] && other.monthFirst)) return
        if (own[j + 1]) return other
      }
    }
    const left = () => {
      for (let j = i - 1; linked(j, 'back', 'link'); j--) {
        const other = refs[j]!
        if (other.kind !== 'date') return
        if (own[j]) return other
      }
    }
    if (ref.loose && !ref.ordinal && !ranged(i - 1)) return
    const near = left()
    const from =
      ranged(i) || !near?.monthFirst ? (right() ?? near) : (near ?? right())
    if (!from) return
    // "5 January from 12 to 14" are hours.
    if (
      from === near &&
      !near.monthFirst &&
      !ref.ordinal &&
      !(ranged(i - 1) && refs[i - 1]!.kind === 'date' && monthOf(refs[i - 1]!))
    )
      return
    ref.m = from.m
    ref.y = from.y
    ref.later = from === near
  })

  /** The days a single mention can be. */
  const days = (ref: Ref): string[] => {
    switch (ref.kind) {
      case 'fixed':
        return ref.dates
      case 'weekday': {
        // "One Saturday in August", "the first Monday of May".
        if (
          is(ref.at - 1, 'part', 'length') ||
          is(past(ref.next, 'skip'), 'in', 'month', 'part')
        )
          return []
        if (!now) return []
        if (ref.nextWeek)
          return [
            ...new Set([
              ...(ref.either ? [weekdayAfter(ref.n, shiftDay(today, 1))] : []),
              weekdayAfter(ref.n, shiftDay(mondayOf(today), 7))
            ])
          ]
        // "Monday, Tuesday and Wednesday", said on a Wednesday.
        const before = refs[refs.indexOf(ref) - 1]
        const last =
          before?.kind === 'weekday' && linked(refs.indexOf(before))
            ? days(before).at(-1)
            : null
        return [
          ...new Set([
            weekdayAfter(ref.n, today),
            ...(last ? [weekdayAfter(ref.n, shiftDay(last, 1))] : [])
          ])
        ]
      }
      case 'named':
        return ref.days.flatMap(([m, d]) => onOrAfter(m, d, today) ?? [])
      case 'date': {
        // "The 5th", without a month: the next one.
        if (!ref.m) {
          // "For Christmas from the 24th": the one next to it.
          const holiday = refs.find((other) => other.kind === 'named')
          const [near] = holiday ? days(holiday) : []
          if (near && ref.ordinal) {
            const day = dayAfter(ref.d, shiftDay(near, -14))
            return day && day <= shiftDay(near, 14) ? [day] : []
          }
          const next = ref.ordinal && now ? dayAfter(ref.d, today) : null
          return next ? [next] : []
        }
        const date = ref.y
          ? iso(ref.y, ref.m, ref.d)
          : onOrAfter(ref.m, ref.d, today)
        return date ? [date] : []
      }
    }
  }
  /** From one mention to another: without a year, the next time it ends. */
  const range = (a: Ref, b: Ref): Stretch[] => {
    const fit = (ref: Ref, from: string): string[] =>
      ref.kind === 'weekday' && !ref.nextWeek
        ? now
          ? [weekdayAfter(ref.n, shiftDay(from, 1))]
          : []
        : ref.kind === 'weekday' && a.kind === 'weekday' && a.nextWeek
          ? [weekdayAfter(ref.n, shiftDay(from, 1))]
          : ref.kind === 'date' && ref.later && !ref.y
            ? [dayAfter(ref.d, from) ?? '']
            : ref.kind === 'date' && !ref.m
              ? ref.ordinal && now
                ? [dayAfter(ref.d, from) ?? '']
                : []
              : ref.kind === 'date' && ref.m && !ref.y
                ? [onOrAfter(ref.m, ref.d, from) ?? '']
                : ref.kind === 'named'
                  ? ref.days.flatMap(([m, d]) => onOrAfter(m, d, from) ?? [])
                  : days(ref)
    const starts: string[] =
      a.kind === 'date' && a.m && !a.y
        ? // It can have begun already: "28 December to 4 January".
          days(b).flatMap((last) => [
            onOrBefore(a.m!, a.d, last) ?? '',
            // "From 28 January to the 3rd" says no month for its end.
            ...(b.kind === 'date' && b.m && !b.later ? [] : days(a))
          ])
        : a.kind === 'named'
          ? days(b).flatMap((last) =>
              a.days.flatMap(([m, d]) => onOrBefore(m, d, last) ?? [])
            )
          : days(a)
    return starts.flatMap((from) =>
      from
        ? fit(b, from).flatMap((last): Stretch[] =>
            last && from <= last && last >= today && last <= shiftDay(from, 100)
              ? [[from, last]]
              : []
          )
        : []
    )
  }

  // One walk over the words, each pattern where it starts.
  const items: Item[] = []
  const add = (item: Partial<Item> & Pick<Item, 'pairs' | 'at' | 'next'>) => {
    items.push({
      open: null,
      start: false,
      single: false,
      whole: false,
      ...item
    })
    return item.next
  }
  const at = new Map(refs.map((ref) => [ref.at, ref]))
  let how: Item['open'] = null
  let aside = false
  for (let i = 0; i < tokens.length;) {
    const t = tokens[i]!
    const ref = at.get(i)
    if (['closed', 'back', 'except'].includes(t.is)) aside = false
    if (t.is === 'aside') aside = true
    if (ref) how = how === null && aside ? 'beside' : how
    else if (t.is === 'back' || t.is === 'except' || t.is === 'beside')
      how = t.is
    else if (aside) how = 'beside'
    else if (!['and', 'comma', 'skip', 'from', 'between'].includes(t.is))
      how = null
    const open: Item['open'] =
      t.state === 'other' ? 'beside' : t.state === 'back' ? 'back' : how
    if (ref) {
      const joint = past(ref.next, 'comma')
      const to = is(joint, 'to', 'until') ? past(joint + 1, 'skip') : -1
      const second =
        at.get(to) ?? at.get(joint + 1) ?? (to > 0 ? at.get(to) : undefined)
      let j = i - 1
      while (is(j, 'skip')) j--
      const before = tokens[j]
      const both =
        before?.is === 'between' && is(ref.next, 'and', 'to')
          ? (at.get(past(ref.next + 1, 'skip')) ?? at.get(ref.next + 1))
          : undefined
      const pair = both ?? (to > 0 ? second : undefined)
      if (pair) {
        i = add({ pairs: range(ref, pair), open, at: i, next: pair.next })
        continue
      }
      const span = past(ref.next, 'comma', 'for', 'skip')
      const length = tokens[span]
      if (length?.is === 'length' && is(span - 1, 'for') && !open) {
        i = add({
          pairs: lasting(days(ref), length.days),
          at: i,
          next: span + 1
        })
        continue
      }
      i = add({
        pairs:
          ref.kind === 'date' && ref.edge
            ? []
            : ref.kind === 'named'
              ? runs(days(ref))
              : days(ref).map((day): Stretch => [day, day]),
        open,
        start: before?.is === 'from',
        single: true,
        at: i,
        next: ref.next
      })
      continue
    }
    if (t.is === 'until') {
      const last = at.get(i + 1) ?? at.get(past(i + 1, 'skip'))
      if (last) {
        const first = items.at(-1)
        const start = first && at.get(first.at)
        const said =
          begun || tokens.slice(0, i).some((x) => dateLike.includes(x.is))
        if (!said) {
          // "Closed until 10 January" starts now.
          const from: Ref = {
            kind: 'fixed',
            at: i,
            next: i,
            dates: now ? [today, shiftDay(today, 1)] : []
          }
          add({
            pairs: range(from, last).filter(([day]) => day === today),
            open,
            at: i,
            next: last.next
          })
        } else if (
          // "From 24 December we are closed until 4 January".
          start &&
          first.single &&
          !first.open &&
          !open &&
          tokens.slice(first.next, i).every(stays)
        ) {
          items.pop()
          add({ pairs: range(start, last), at: first.at, next: last.next })
        } else add({ pairs: [], at: i, next: last.next })
        i = last.next
        continue
      }
    }
    if (t.is === 'length' || t.is === 'weekof') {
      const j = past(i + 1, 'from', 'skip', 'comma')
      const first = at.get(j) ?? at.get(i + 1)
      if (first && (t.is === 'weekof' || is(i + 1, 'from'))) {
        i = add({
          pairs:
            t.is === 'length'
              ? lasting(days(first), t.days)
              : days(first).flatMap((from) =>
                  [4, 5, 6].map((n): Stretch => [from, shiftDay(from, n)])
                ),
          open,
          at: i,
          next: first.next
        })
        continue
      }
    }
    // "Next week for inventory" is all of it; "in January for inventory" not.
    if (
      t.is === 'period' &&
      now &&
      (!t.unsure || (t.unsure === 'why' && /week/.test(t.unit)))
    )
      add({
        // "The rest of the month we are open" is all but the closed days.
        pairs:
          open === 'back' && t.which === 'rest'
            ? []
            : periodOf(t.which, t.unit),
        whole: true,
        open,
        at: i,
        next: i + 1
      })
    if (t.is === 'month') {
      const inside =
        is(i - 1, 'in') ||
        ['en', 'for'].includes(tokens[i - 1]?.w ?? '') ||
        // "From July to August".
        (is(i - 1, 'from') && is(i + 1, 'to', 'until') && is(i + 2, 'month'))
      const first = items.at(-1)
      const follows =
        is(i - 1, 'and', 'to', 'until') && first?.whole && first.next === i - 1
      if ((inside || follows) && !t.unsure && !topical(tokens[i + 1]?.w)) {
        const [y, next] = withYear(i + 1)
        const day = iso(
          y ??
            (Number(today.slice(5, 7)) === t.m
              ? yearOf(today)
              : yearOf(onOrAfter(t.m, 1, today)!)),
          t.m,
          1
        )!
        const whole: Stretch = [day, lastOfMonth(day)]
        i = add({
          // Said in the middle of that month.
          pairs: day < today ? [whole, [today, whole[1]]] : [whole],
          whole: true,
          open,
          at: i,
          next
        })
        if (follows && !is(first.next, 'and')) {
          // "From July to September", also what lies between.
          const [from] = first.pairs[0] ?? ['']
          if (from && from < whole[1])
            items.at(-1)!.pairs.push([from, whole[1]])
        }
        continue
      }
    }
    i++
  }

  /** "Over Christmas" can be each of its days, or some in a row. */
  function runs(all: string[]): Stretch[] {
    return all.flatMap((from) =>
      all.flatMap((last): Stretch[] =>
        last >= from &&
        Array.from({ length: all.length }, (_, n) => shiftDay(from, n))
          .filter((day) => day <= last)
          .every((day) => all.includes(day)) &&
        last <= shiftDay(from, all.length - 1)
          ? [[from, last]]
          : []
      )
    )
  }
  function lasting(starts: string[], length: number | null): Stretch[] {
    return length
      ? starts.flatMap((from): Stretch[] => [
          [from, shiftDay(from, length - 1)],
          // "One week from Sunday" often ends on a Sunday.
          ...(length % 7 ? [] : ([[from, shiftDay(from, length)]] as const))
        ])
      : []
  }
  function periodOf(which: string, unit: string): Stretch[] {
    const soon = [today, shiftDay(today, 1)]
    const monday = mondayOf(today)
    if (unit === 'year')
      return soon.map((from): Stretch => [from, `${yearOf(today)}-12-31`])
    if (unit === 'week') {
      const first = which === 'next' ? shiftDay(monday, 7) : monday
      return (which === 'next' ? [first] : [first, ...soon]).flatMap((from) =>
        [4, 5, 6].map((n): Stretch => [from, shiftDay(first, n)])
      )
    }
    if (unit === 'weekend') {
      const saturday = shiftDay(monday, which === 'next' ? 12 : 5)
      return [
        [saturday, shiftDay(saturday, 1)],
        [shiftDay(saturday, -1), shiftDay(saturday, 1)]
      ]
    }
    if (which !== 'next')
      return soon.map((from): Stretch => [from, lastOfMonth(today)])
    const first = shiftDay(lastOfMonth(today), 1)
    return [[first, lastOfMonth(first)]]
  }

  function endOf(unit: string, next: boolean): string[] {
    if (unit === 'year') return [`${yearOf(today)}-12-31`]
    if (unit === 'month')
      return [lastOfMonth(next ? shiftDay(lastOfMonth(today), 1) : today)]
    const monday = shiftDay(mondayOf(today), next ? 7 : 0)
    return [4, 5, 6].map((n) => shiftDay(monday, n))
  }

  // "For the next two weeks", when he names no day at all.
  if (now && !refs.length && !items.length) {
    const lengths = tokens.filter((t) => t.is === 'length')
    const [only] = lengths
    if (
      lengths.length === 1 &&
      only?.is === 'length' &&
      only.unsure !== true &&
      !tokens.some((t) => ['part', 'month'].includes(t.is))
    )
      return {
        closed: lasting([today, shiftDay(today, 1)], only.days),
        opened: []
      }
  }

  // The days he is open again, or named as open, are never closed.
  const opened = items.filter(
    ({ open: how }) => how === 'back' || how === 'except'
  )
  let closed = items.filter((item) => !item.open)
  // A part of a week or a month is not the whole of it.
  const partial =
    tokens.some((t) => t.is === 'part' || t.is === 'length') ||
    closed.some((item) => !item.whole)
  if (partial) closed = closed.filter((item) => !item.whole)
  const ending = closed.map((item) => {
    if (is(item.next, 'reopens') || is(past(item.next, 'comma'), 'reopens'))
      return item.single
        ? []
        : item.pairs.flatMap(([from, last]): Stretch[] =>
            from < last ? [[from, shiftDay(last, -1)]] : []
          )
    const back = opened.find(
      ({ open: how, at }) => how === 'back' && at > item.at
    )
    if (!back) return item.start ? [] : item.pairs
    const ref = refs.find((r) => r.at === back.at)
    // "Back next week" names no day to count back from.
    if (!ref) return item.start ? [] : item.pairs
    const direct =
      (item.single || item.start) &&
      tokens
        .slice(item.next, back.at)
        .every((t) =>
          [
            'comma',
            'and',
            'but',
            'link',
            'skip',
            'from',
            'to',
            'back'
          ].includes(t.is)
        )
    return item.pairs.flatMap(([from, last]): Stretch[] => {
      const next = shiftDay(from, 1)
      const first =
        ref.kind === 'weekday'
          ? now
            ? weekdayAfter(ref.n, next)
            : null
          : ref.kind === 'date' && ref.later && !ref.y
            ? dayAfter(ref.d, next)
            : ref.kind === 'date' && ref.m && !ref.y
              ? onOrAfter(ref.m, ref.d, next)
              : days(ref)[0]
      if (!first || first <= from)
        return direct || item.start ? [] : [[from, last]]
      // "3 to 10 January but open on 6 January" is two closures.
      if (!item.whole && !item.single && first < last) return []
      return first <= last || direct
        ? [[from, shiftDay(first, -1)]]
        : item.start ||
            // "Closed 3 January ... back 11 January": how long is not clear.
            (item.single && closed.length === 1 && first > shiftDay(last, 1))
          ? []
          : [[from, last]]
    })
  })
  const isOpen = ([from, last]: Stretch) =>
    opened.some((item) => {
      const ref = refs.find((r) => r.at === item.at)
      // "Except Friday": every Friday in it. "Back on Friday": the next one.
      return ref?.kind === 'weekday' && item.single
        ? weekdayAfter(
            ref.n,
            item.open === 'back' ? shiftDay(from, 1) : from
          ) <= last
        : item.pairs.some(([a, b]) => a <= last && b >= from)
    })
  // "24, 25 and 26 December": days that follow each other are one stretch,
  // when nothing else stands between them.
  const found: Stretch[] = []
  let chain: Stretch[] = []
  closed.forEach((item, n) => {
    const pairs = [
      ...new Map(ending[n]!.map((pair) => [pair.join(), pair])).values()
    ].filter((pair) => !isOpen(pair))
    const before = closed[n - 1]
    const next =
      before &&
      tokens
        .slice(before.next, item.at)
        .every((t) => ['and', 'comma', 'skip', 'from', 'in'].includes(t.is))
    chain = [
      ...pairs,
      ...(next ? chain : []).flatMap(([from, end]) =>
        pairs
          .filter(([day]) => day === shiftDay(end, 1))
          .map(([, last]): Stretch => [from, last])
      )
    ]
    found.push(...chain)
  })
  return {
    closed: found,
    opened: opened.flatMap((item) => (item.open === 'back' ? item.pairs : []))
  }
}
const dateLike: Kind[] = [
  'day',
  'date',
  'month',
  'weekday',
  'near',
  'named',
  'period',
  'endof',
  'weekof'
]
/** Between "24 December" and "until 4 January": he stays closed. */
const stays = (t: Token) =>
  ['comma', 'and', 'skip', 'link', 'closed', 'from'].includes(t.is) ||
  (t.is === 'word' &&
    /^(?:(?:at|the|shop|store|office|stay|stays|staying|remain|remains|probably|noon|midday|pm|am|uhr|restons|bleiben|geschlossen|estamos|siamo|zijn|wij|we|est|et|a|\d+) ?)+$/.test(
      t.w
    ))
/** "In the August sale" is no August. */
const topical = (word: string | undefined) =>
  /^(?:sales?|campaigns?|launch|drops?|collections?|newsletters?|offers?|deals?)$/.test(
    word ?? ''
  )

// ---- Sentences that say it ------------------------------------------------

/** More ways to say it than `isClosed` knows for a single day. */
const quiet = [
  // Closing itself, not "the sale closes".
  "(?:we|i|shops?|stores?|offices?|studios?|warehouse|business|company|team)(?:'ll| will| are| is)?(?: all| both)? (?:clos(?:e|es|ing)|shuts?|shutting)(?! (?:the |our |this )?(?:sale|offer|deal|orders?|list|event))",
  "(?:not|\\p{L}+n't|never|no longer)(?: be)? open",
  "(?:are|am|is|be|we'?re|i'?m) (?:all )?(?:off|out of (?:the )?office)(?! to(?!\\p{L}))",
  "(?:(?:we|i)(?:'re|'m| are| am)?(?: do not| don't| will not| won't| aren't| not)|(?:nobody|no one)(?: is| will)?)(?: be)? work(?:ing|s)?(?= (?:from |on |until |between )?(?:the )?\\d)",
  "(?:we|i)(?:'re|'m| are| am) out(?= (?:from |on |until |till |between )?(?:the )?\\d)",
  '(?:our|my|the)(?: \\w+)? (?:vacation|holidays?|break|leave|closure|shutdown)(?= (?:is|are|from|runs?|starts?|will|goes)(?!\\p{L})|:| ?\\d)',
  '^(?:\\w+ )?(?:vacation|holidays?|annual leave|closure|time off)(?=:? (?:from |between )?(?:the )?\\d)',
  '(?:tak(?:e|ing)|hav(?:e|ing)|on) (?:a |our |the )?(?:\\w+ )?(?:break|vacation|leave|holidays?)(?! (?:sale|offer|e-?mail|campaign|gift))',
  '(?:tak(?:e|ing)|hav(?:e|ing)) (?:\\w+ ){1,3}off|time off|shut(?:s|ting)? ?down|off work',
  // No emails.
  `(?:pause|stop|skip|hold)\\w*(?: \\w+){0,3} (?:${mails}|sending)`,
  `(?:pause|stop) (?:everything|it all|all of it)|turn(?:ed)? off (?:\\w+ ){0,2}${mails}`,
  `no (?:(?:more|marketing|new|other|campaign|promo) )?${mails}|no marketing`,
  `(?:don't|do not) (?:want|need|schedule|plan|make|create|put)(?: to (?:send|have|see|get))? (?:any(?:thing)?|new|${mails})`,
  `(?:won't|will not|can't|cannot|can not|not|\\p{L}+n't)(?: be)? send(?:ing)?(?: out)? (?:any(?:thing)?|${mails})`,
  'nothing (?:goes|to go|should go) out|(?:send|schedule|plan) nothing|nothing(?= (?:next|this|from|on|between|until|\\d))',
  'unavailable|not available|nobody is (?:here|in|around)|skip(?= (?:next|this|the week))',
  '^(?:away|out|off)(?= (?:from|on|until|till|between|the|\\d))',
  '(?:keep|leave)(?!\\p{L})[^.!?\\n]{0,60}(?<!\\p{L})(?:free|empty|quiet|clear)(?! (?:shipping|gifts?|delivery|samples?))',
  // Other languages.
  'keine? (?:e-?mails?|mails?|newsletter|kampagnen?)|schlie(?:ß|ss)en|\\p{L}*urlaub|ruhetage?|nichts (?:ver)?(?:schicken|senden)|haben wir zu|wir haben zu',
  "on ferme|ferm(?:ons|era|erons|eture)|en vacances|en congés?|(?:pas d'|pas de |aucune? )(?:e-?mails?|mails?|newsletters?|campagnes?)",
  'chiud(?:iamo|e|eremo)|chiusura|(?:nessuna?|niente) (?:e-?mails?|newsletter)|in (?:ferie|vacanza)|non (?:inviare|inviate|mandare|mandate|vogli\\p{L}+) (?:\\w+ )?(?:e-?mails?|newsletter)',
  'vamos a cerrar|cerramos|cerraremos|cierre|(?:sin|ning[uú]n) (?:correos?|e-?mails?)|no (?:quiero|queremos|env\\p{L}+|mand\\p{L}+) (?:\\w+ )?(?:correos?|e-?mails?)|de vacaciones',
  'geen (?:e-?mails?|mails?|nieuwsbrieven)|op vakantie|sluiten|dicht',
  'não envi\\p{L}+ (?:e-?mails?|nada)|fechamos|encerrad[oa]s?|sem e-?mails?|de férias'
].join('|')
const quietWords = new RegExp(`(?<!\\p{L})(?:${quiet})(?!\\p{L})`, 'iu')
/**
 * "We were closed" is over, "we close at 5" is no closed day, "there is no
 * email on 5 January" is about the plan, and "voting is closed" is not him.
 */
const over = new RegExp(
  `(?<!\\p{L})(?:(?:clos(?:e|es|ing)|shuts?) (?:early|late|at (?:noon|\\d{1,2}(?! ?\\p{L})|\\d{1,2} on))|(?:were|was) (?:closed|away|shut)|used to be|last (?:year|month|week|time)|(?<!(?:to|can (?:we|you|i)|could (?:we|you|i)|please) )(?:had|have|has|see|sees|is|are|were|was) no ${mails}|${mails} (?:yet|went|planned|geplant)|keine ${mails} [^,;]{0,60}geplant|(?:holidays?|vacation|break) (?:is|are) over|(?:forget|cancel|ignore|undo|remove|delete)(?: that)?:? (?:we |i |our |the )?(?:'re |are |am )?(?:closed|closure|closing|holidays?|vacation)|(?:registrations?|entry|entries|voting|waitlist|giveaway|contest|pre-?orders?|orders?|sales?|offer|comments|sign-?ups?)(?: is| are| will be)? clos\\p{L}+)(?!\\p{L})`,
  'iu'
)
/** "We are not closed", "we won't be away", "don't stop emails". */
const not =
  "(?:not|\\p{L}+n't|never|no longer|nicht|niet|pas|non|não|nunca|mai|no(?= (?:est\\p{L}+|vamos|cerr\\p{L}+)))"
const denied = new RegExp(
  `(?<!\\p{L})(?:${not} (?:(?:be|been|being|going|vamos|to|all|on|in|a|our|the|really|actually|annual|christmas|est\\p{L}+|siamo|sommes|zijn|wij|im) ){0,3}(?:closed|closing|close|away|shut|vacation|holidays?|leave|geschlossen|ferm(?:é|e|ée|és|ées|er)|cerrad[oa]s?|cerramos|cerrar|chius[oiae]|gesloten|dicht|fechad[oa]s?|urlaub|vacances|vacaciones|ferie|vacanza|vakantie|férias)|(?:no|have no|kein(?:en?)?|pas de|geen|nessuna|sin) (?:vacation|holidays?|urlaub|vacances|vakantie|vacanza|vacaciones)|${not} (?:to )?(?:stop|pause|skip|cancel|hold)\\p{L}*|(?:ne|n')\\s?ferm\\p{L}+ pas|não fechamos|non chiudiamo|(?:schlie(?:ß|ss)en|sluiten) [^,;]{0,60}(?:nicht|niet))(?!\\p{L})`,
  'iu'
)
const asking =
  /^\s*(?:(?:and|so|but|when|why) )*(?:are|were|is(?! it (?:possible|ok|okay|fine|alright))|was|am|did|do(?! not)|does|should|shall|will|when)(?!\p{L})[^.!\n]*\?|^\s*(?:why|how come|what if|if)(?!\p{L})/iu
/** "No emails about discounts" is no closed day. */
const about = new RegExp(
  `(?<!\\p{L})${mails}[^.!?\\n]{0,60}(?<!\\p{L})(?:about|regarding|promoting)(?!\\p{L})|(?<!\\p{L})${mails} to (?!(?:go|be|any|every|all|our|customers|my|the)|\\d)\\p{L}+`,
  'iu'
)

/** Words that say nothing by themselves, next to a day. */
const small = new Set(
  (
    'st nd rd th it its is was will be from starting start starts begin begins beginning end ending ends on for of the and a an we i are am re ll s m please thanks thank you yes yep ok okay sure then have has had got haben hat habe until till through thru up to including inclusive incl both day days date dates that thats this next between our so just only also too well as another second one more plus which those these  auch aussi también anche ook também again back open opening reopen reopening return returning resume tomorrow today now tonight week weekend first last eve ' +
    'vom von ab bis zum zur der die den dem und wir sind ist am im zwischen wieder du au le la les et nous sommes est jusqu entre del de el al y es somos estamos desde hasta dal dalla il lo e siamo fino tra van tot en met het zijn wij om t do da o ao até danke merci gracias grazie bedankt obrigado ja oui sí si'
  ).split(' ')
)
/** Words of a closure itself; with others a whole month may be a part of it. */
const closing = new Set(
  (
    'close closed closes closing shut away off out holiday holidays vacation break leave annual summer winter christmas emails email mails mail e campaign campaigns newsletter newsletters anything nothing everything any no not don t won can send sending want need pause stop skip schedule whole entire full office shop store team warehouse studio business company cafe café bakery restaurant salon boutique bar gallery showroom workshop atelier factory my do does want take taking keep free empty like every year always usual usually working work available unavailable during throughout ' +
    'geschlossen betriebsferien betriebsurlaub urlaub keine ganzen gesamten haben schließen laden fermé fermés fermée fermées fermons vacances congé congés boutique pas tout cerrado cerrados cerrada cerradas cerramos tienda vacaciones sin correos todo chiuso chiusi chiusa chiudiamo negozio ferie vacanza niente nessuna tutto gesloten winkel vakantie geen hele fechado fechados fechada loja férias sem todo o'
  ).split(' ')
)
/** Why he is closed; these say nothing about how long. */
const reasons = new Set(
  'due because owing reason reasons personal private family inventory stocktaking stocktake stock take count renovation renovations refurbishment repair repairs maintenance illness sick sickness health surgery moving relocation travel travelling traveling trip wedding funeral training wegen inventur umbau renovierung krankheit umzug pour cause inventaire travaux maladie rénovation déménagement por para inventario reformas obras enfermedad mudanza per lavori malattia trasloco ristrutturazione wegens voor inventarisatie verbouwing ziekte verhuizing inventário reforma doença mudança'.split(
    ' '
  )
)
/** He does not know the days himself yet. */
const unsure =
  /(?<!\p{L})(?:not sure|don't know|unsure|which (?:days?|dates?|weeks?)|maybe|perhaps|some(?:where|time)|certain|(?:do not|don't|will) (?:know|tell)|tell you|to follow|later|tb[acd]|to be confirmed|now and then|a while|not (?:the whole|all)|(?:a|some) (?:\p{L}+ )?(?:holiday|vacation|break|days?|time)|vielleicht|peut-être|quizás|forse|misschien|talvez)(?!\p{L})/iu
const wordsOf = (t: Token) => t.w.match(/[\p{L}\p{M}]+/gu) ?? []
const known = (t: Token) => wordsOf(t).every((word) => small.has(word))

/** The words of a sentence, and what each part of it is about. */
function read(sentence: string): Token[] {
  const tokens = words(sentence)
  const parts: Token[][] = []
  for (const t of tokens)
    if (
      !parts.length ||
      ['comma', 'and', 'but'].includes(t.is) ||
      t.w.startsWith('but ') ||
      (t.is === 'link' && /^(?:then|so)$/.test(t.w))
    )
      parts.push([t])
    else parts.at(-1)!.push(t)
  const judged = parts.map((part, n) => {
    const text = sentence
      .slice(part[0]!.p, parts[n + 1]?.[0]!.p)
      .replace(/^[,;&+\s]+/, '')
      .replace(/^(?:and|but|so|then|because|please|und|et|y) /, '')
    const topic = part.some((t) => t.is === 'aside')
    const dated = part.some((t) => dateLike.includes(t.is))
    const strange = part.some(
      (t) => ['word', 'aside', 'beside'].includes(t.is) && !known(t)
    )
    const state: State | null = over.test(text)
      ? 'other'
      : denied.test(text)
        ? 'back'
        : isClosed(text) ||
            quietWords.test(text) ||
            part.some(
              (t) => t.is === 'closed' && !/^(?:no|not|don't)$/.test(t.w)
            )
          ? 'closed'
          : part.some((t) => t.is === 'back')
            ? 'back'
            : topic || (strange && dated)
              ? 'other'
              : null
    // "No email on 5 January but one on 6 January".
    const turned = n > 0 && /^but/.test(part[0]!.w) && state !== 'closed'
    return { part, topic, dated, state: turned && dated ? 'back' : state }
  })
  // "Keep 3 and 4 January free" says it over two parts.
  if (
    !judged.some(({ state }) => state === 'closed' || state === 'back') &&
    !over.test(sentence) &&
    (isClosed(sentence) || quietWords.test(sentence))
  )
    for (const one of judged) if (!one.topic) one.state = 'closed'
  judged.forEach((one, n) => {
    const next = judged[n + 1]
    // "Stocktaking 3 to 10 January, no emails then".
    if (
      one.state === 'other' &&
      !one.topic &&
      next?.state === 'closed' &&
      !next.dated &&
      !over.test(sentence)
    )
      one.state = 'closed'
  })
  // A part with days only is about the same as the one before it.
  let last = judged.find(({ state }) => state)?.state ?? null
  const doubt = unsure.test(sentence)
  // 0: every word is known, 1: only a reason is not, 2: more.
  let vague = 0
  for (const { part, state } of judged) {
    last = state ?? last
    // "Fermés une semaine | en janvier" is one thing.
    vague = Math.max(
      doubt ? 2 : 0,
      state ? 0 : vague,
      ...part
        .flatMap((t) => (t.is === 'word' ? wordsOf(t) : []))
        .map((word) =>
          small.has(word) || closing.has(word) ? 0 : reasons.has(word) ? 1 : 2
        )
    )
    for (const t of part) {
      if (last) t.state = last
      if (vague) t.unsure = vague > 1 || 'why'
    }
  }
  return tokens
}
/** This sentence says that he is closed or wants no emails. */
const says = (sentence: string, tokens: Token[]) =>
  tokens.some((t) => t.state === 'closed') &&
  (isClosed(sentence) || quietWords.test(sentence)) &&
  !about.test(sentence) &&
  !asking.test(sentence)
const neutral = (sentence: string, tokens: Token[]) =>
  tokens.every(
    (t) => !['word', 'part', 'aside', 'beside'].includes(t.is) || known(t)
  ) && sentence.length < 200

/** How people type it: "dont", "3jan", "tmrw", "were closed". */
const tidy = (sentence: string) =>
  sentence
    .replace(
      /(?<!\p{L})(are|is|was|were|wo|do|ca|does|did|would|should|could|have|has)nt(?!\p{L})/gu,
      "$1n't"
    )
    .replace(
      /(?<!\p{L})im (?=(?:away|closed|off|out|on|not|taking)(?!\p{L}))/gu,
      "i'm "
    )
    .replace(
      /(?:^|(?<=[,;] ?))were (?=(?:all )?(?:closed|closing|away|shut|off|out|on|not|taking)(?!\p{L})[^?]*$)/u,
      "we're "
    )
    .replace(/(?<!\p{L})(?:tmrw|tmr|tmw|tomm?orr?ow)(?!\p{L})/gu, 'tomorrow')
    .replace(/(?<!\p{L})wk(?!\p{L})/gu, 'week')
    .replace(gluedDay, '$1 ')
    .replace(gluedMonth, '$1 ')
const gluedDay = new RegExp(
  `(?<![\\p{L}\\d])(\\d{1,2}\\.?)(?=(?:${month})(?!\\p{L}))`,
  'gu'
)
const gluedMonth = new RegExp(`(?<!\\p{L})(${month})(?=\\d{1,2}(?!\\d))`, 'gu')

/** "3. Januar", "Jan. 3" and "10.1." do not end a sentence. */
function sentencesOf(text: string) {
  const raw = text.normalize('NFC').replace(/[’‘`´]/g, "'")
  const sentences: string[] = []
  let from = 0
  for (const mark of raw.matchAll(/([.!?])\s+|\n+/g)) {
    const word = plain(
      raw.slice(mark.index + mark[0].length).match(/^\p{L}+/u)?.[0] ?? ''
    )
    const before = plain(
      raw.slice(from, mark.index).match(/[\p{L}\d]+$/u)?.[0] ?? ''
    )
    const after = raw.slice(mark.index + mark[0].length)
    if (
      mark[1] === '.' &&
      ((/\d$/.test(before) && (months.has(word) || !/^\p{Lu}/u.test(after))) ||
        // A short month or weekday: "Jan. 3", "So. 3. Januar".
        (before.length <= 5 &&
          before.length > 1 &&
          /^\d/.test(after) &&
          (months.has(before) ||
            weekdays.has(before) ||
            /^(?:mo|di|mi|do|fr|sa|so|incl|inkl)$/.test(before))))
    )
      continue
    sentences.push(raw.slice(from, mark.index + 1))
    from = mark.index + mark[0].length
  }
  sentences.push(raw.slice(from))
  return sentences.map((s) => tidy(plain(s).trim())).filter(Boolean)
}

type Said = {
  /** The owner's messages in this conversation, the latest last. */
  messages: readonly string[]
  /** Today in the store's timezone, yyyy-mm-dd. */
  today: string
  /** The latest message is the one he sent now: "next week" counts. */
  now: boolean
}
type Sentence = {
  text: string
  tokens: Token[]
  says: boolean
  now: boolean
  n: number
}

/** Every stretch he wrote that he is closed or wants no emails. */
export function closedStretches({ messages, today, now }: Said): Stretch[] {
  const sentences = messages.flatMap((message, n) =>
    sentencesOf(message.slice(0, 5000)).map((text): Sentence => {
      const tokens = read(text)
      return {
        text,
        tokens,
        says: says(text, tokens),
        now: now && n === messages.length - 1,
        n
      }
    })
  )
  const dated = (s: Sentence) => s.tokens.some((t) => dateLike.includes(t.is))
  /**
   * "We go on holiday 24 December. No emails until 4 January": the days of
   * the sentences before it say when it begins, so it is not today.
   */
  const ends = (tokens: Token[], at: number) => {
    let i = at - 1
    while (i >= 0 && ['skip', 'year', ...dateLike].includes(tokens[i]!.is)) i--
    return tokens[i]?.is === 'until'
  }
  const begun = (i: number) =>
    sentences[i]!.tokens.some((t) => t.is === 'until') &&
    sentences.slice(0, i).some(
      ({ tokens, n }) =>
        n >= sentences[i]!.n - 1 &&
        !tokens.some((t) => t.is === 'weekly') &&
        tokens.some((t, at) => {
          const before = tokens[at - 1]
          const next = tokens[at + 1]
          return (
            dateLike.includes(t.is) &&
            (t.state === 'back' ||
              (t.state === 'closed' && !ends(tokens, at)) ||
              // "Our sale ends 20 December", in the same message.
              (t.state !== 'closed' &&
                n === sentences[i]!.n &&
                (t.is === 'date' ||
                  (t.is === 'day' &&
                    (before?.is === 'month' ||
                      next?.is === 'month' ||
                      (next?.is === 'skip' &&
                        tokens[at + 2]?.is === 'month'))))))
          )
        })
    )
  const all = (tokens: Token[], fresh: boolean, begun = false) =>
    [true, false].flatMap((dayFirst) =>
      // "24/12 to 2/1" can only be day first.
      tokens.every(
        (t) => t.is !== 'date' || (t.dayFirst || dayFirst ? t.b : t.a) <= 12
      ) &&
      (dayFirst || tokens.some((t) => t.is === 'date' && !t.dayFirst))
        ? [stretchesOf(tokens, { today, now: fresh, dayFirst, begun })]
        : []
    )
  const closed = sentences.map((s, i): Stretch[] => {
    const of = (tokens: Token[], fresh: boolean) =>
      all(tokens, fresh, begun(i)).flatMap((found) => found.closed)
    if (s.says) return of(s.tokens, s.now)
    if (!dated(s) || !neutral(s.text, s.tokens) || s.text.endsWith('?'))
      return []
    const near = sentences.filter(
      (other) =>
        other.says &&
        !other.tokens.some((t) => t.is === 'weekly' || t.is === 'beside') &&
        (other.n === s.n ||
          other.n === s.n - 1 ||
          (other.n === s.n + 1 && !dated(other)))
    )
    if (!near.length) return []
    // "Closed from 3 January" … "until 10 January": his answer goes on.
    const before = sentences[i - 1]
    if (before?.says && dated(before)) {
      const first = s.tokens.find(
        (t) => !['skip', 'comma', 'link'].includes(t.is)
      )
      const goesOn = first && ['to', 'until', 'back'].includes(first.is)
      const last = before.tokens.findLastIndex((t) => t.is === 'from')
      const openEnd =
        last >= 0 &&
        !before.tokens
          .slice(last)
          .some((t) => ['to', 'until', 'length'].includes(t.is))
      if (goesOn || openEnd) {
        const answer =
          goesOn ||
          s.tokens.some((t) => ['to', 'until', 'and', 'from'].includes(t.is))
            ? s.tokens
            : [{ is: 'to', w: 'to' } as Token, ...s.tokens]
        // "Tomorrow" in the message before was another day.
        const old =
          before.now === s.now ||
          !before.tokens.some((t) =>
            ['near', 'weekday', 'period'].includes(t.is)
          )
        return old
          ? of([...before.tokens, { is: 'comma', w: ',' }, ...answer], s.now)
          : []
      }
    }
    return of(s.tokens, s.now)
  })
  // "On 11 January we are open again", said after it, also counts.
  const open = sentences.map((s) =>
    s.tokens.some((t) => t.state === 'back')
      ? all(s.tokens, s.now).flatMap((found) => found.opened)
      : []
  )
  return closed.flatMap((stretches, i) => {
    if (!stretches.length) return []
    const opened = open.slice(i + 1).flat()
    return stretches.flatMap(([from, last]): Stretch[] => {
      const first = opened
        .filter(([a, b]) => a <= last && b >= from)
        .map(([a]) => a)
        .sort()[0]
      return !first
        ? [[from, last]]
        : first === last && from < last
          ? [[from, shiftDay(last, -1)]]
          : []
    })
  })
}

/**
 * GROS heard closed days. True when he named days and did not clearly say
 * something else ("not closed", "our sale is 3 to 10 January").
 */
export function mayBeClosed(messages: readonly string[]) {
  return messages.slice(-2).some((message) =>
    sentencesOf(message.slice(0, 5000)).some((sentence) => {
      if (/^(?:when|why|how|what)(?!\p{L})[^.!]*\?$/u.test(sentence))
        return false
      if (about.test(sentence) || over.test(sentence)) return false
      const tokens = read(sentence)
      const has = (...kinds: Kind[]) => tokens.some((t) => kinds.includes(t.is))
      return (
        (tokens.some((t) => t.state === 'closed') ||
          (!has('aside') && !denied.test(sentence))) &&
        (has(
          'length',
          'part',
          ...dateLike.filter((kind) => kind !== 'weekday')
        ) ||
          (has('weekday') && !has('weekly')))
      )
    })
  )
}
