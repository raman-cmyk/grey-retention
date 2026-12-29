import type { SendTopic } from './send-brief'

/**
 * CAMP-HOLIDAY-001: which real emails belong to a holiday on the calendar.
 * A term is plain words without punctuation. One pattern is made from it for
 * both the database filter and the ranking here, so they never disagree.
 */
const aliases: [RegExp, string[]][] = [
  [/^(lunar|chinese) new year/, ['lunar new year', 'chinese new year']],
  [/^new year/, ['new year']],
  [/^christmas/, ['christmas', 'xmas']],
  [/^valentine/, ['valentine']],
  [/^mother/, ['mothers day']],
  [/^father/, ['fathers day']],
  [/^(easter|good friday)/, ['easter']],
  [/^black friday/, ['black friday', 'bfcm']],
  [/^martin luther king/, ['martin luther king', 'mlk']],
  [/^labou?r day/, ['labor day', 'labour day']],
  [/^hanukkah/, ['hanukkah', 'chanukah']],
  [/^diwali/, ['diwali', 'deepavali']]
]
const julyFourth = ['4th of july', 'fourth of july', 'july 4th']

/** Subjects of any holiday email, for when the exact holiday has too few. */
export const anyHolidayTerms = [
  'christmas',
  'xmas',
  'new year',
  'valentine',
  'mothers day',
  'fathers day',
  'easter',
  'halloween',
  'thanksgiving',
  'black friday',
  'cyber monday',
  'boxing day',
  'hanukkah',
  'holiday',
  'festive'
]

/** CAMP-SEND-001: the subject words of an idea GROS suggests. */
export const topicTerms: Record<SendTopic, string[]> = {
  sale: ['sale', 'off', 'discount', 'save', 'deal', 'deals'],
  new: ['new', 'introducing', 'just dropped', 'just landed', 'launch'],
  stock: ['back in stock', 'restock', 'restocked', 'is back', 'are back'],
  holiday: anyHolidayTerms,
  other: []
}
/** GROS-ASK-004: GROS's own words, safe to search with ("early access, vip"). */
export const likeTerms = (words: string) =>
  [
    ...new Set(
      words
        .toLowerCase()
        .split(',')
        .map((term) =>
          term
            .replace(/['‘’.]/g, '')
            .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ')
            .trim()
            .slice(0, 40)
            .trim()
        )
        .filter((term) => term.length >= 2)
    )
  ].slice(0, 12)
/** Common subject words, for when a kind has too few emails of its own. */
export const anyEmailTerms = [
  ...['your', 'you', 'the', 'our', 'new', 'now', 'for', 'this', 'free'],
  ...['sale', 'off', 'gift', 'best', 'shop']
]

/** The words that name these holidays ("Christmas Eve, Hanukkah begins"). */
export function holidayTerms(holiday: string, date = ''): string[] {
  const terms = holiday
    .toLowerCase()
    .split(',')
    .map((name) =>
      name
        .replace(/\(.*?\)/g, ' ')
        .replace(/['‘’.]/g, '')
        .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ')
        .trim()
    )
    .flatMap((name) => {
      // India has its own Independence Day, in August.
      if (name === 'independence day' && date.slice(5) === '07-04')
        return [name, ...julyFourth]
      const known = aliases.find(([rule]) => rule.test(name))
      return known ? known[1] : name.replace(/ (begins|sales)$/, '')
    })
  return [
    ...new Set(terms.filter((t) => t.length >= (/[^ -~]/.test(t) ? 2 : 3)))
  ].slice(0, 12)
}

/**
 * Whole words, with or without the apostrophes and dots people leave out:
 * "St Patricks Day" and "St. Patrick’s Day" are one. No backslashes, so it
 * reads the same in JavaScript, Postgres and a quoted PostgREST value.
 */
function pattern(terms: readonly string[]) {
  const words = terms.map((term) =>
    term
      .split(' ')
      .map((word) =>
        word === 'st'
          ? 'st[.]?'
          : word.length > 3 && word.endsWith('s')
            ? `${word.slice(0, -1)}['’]?s['’]?`
            : word
      )
      .join(' ')
  )
  return `(^|[^a-z0-9])(${words.join('|')})(['’]?s)?([^a-z0-9]|$)`
}

export function mentions(terms: readonly string[], text: string) {
  if (!terms.length) return false
  let words = text.replace(/\s+/g, ' ')
  // Lunar New Year is another day than New Year's Eve.
  if (!terms.includes('lunar new year'))
    words = words.replace(/(lunar|chinese) new year/gi, '')
  return new RegExp(pattern(terms), 'i').test(words)
}

/** A PostgREST `or` filter: any of the terms in this column. */
export const termFilter = (terms: readonly string[], column: string) =>
  `${column}.imatch."${pattern(terms)}"`

/** 2: the subject names the holiday. 1: its opening words do. 0: neither. */
export function holidayRank(
  terms: readonly string[],
  subject: string,
  text = ''
) {
  if (mentions(terms, subject)) return 2
  return mentions(terms, text.slice(0, 2000)) ? 1 : 0
}
