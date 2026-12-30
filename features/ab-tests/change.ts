import { z } from 'zod'

/**
 * ABT-001: what version B of a flow has instead, and how it is made from
 * version A. Pure. Nothing is designed again: an offer test puts another of
 * the store's own codes and its percent in place of the first, in the words
 * a reader sees; a subject test changes one subject. When the old offer
 * would still show somewhere, no version B is made.
 */
const code = z.object({
  code: z.string().regex(/^[A-Za-z0-9_-]{2,40}$/),
  percent: z.int().min(1).max(100)
})
/** Plain words: Klaviyo reads braces and tags as code. */
const plain = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .regex(/^[^{}<>\r\n]*$/)
export const offerChange = z
  .object({ from: code, to: code })
  .refine(
    ({ from, to }) =>
      from.code.toUpperCase() !== to.code.toUpperCase() &&
      from.percent !== to.percent
  )
export const subjectChange = z.object({
  subject: plain(150).min(3),
  preview: plain(150),
  /** Version A's subject when the test was made, for the list. */
  was: z.string().max(300).default('')
})
export type OfferChange = z.infer<typeof offerChange>
export type SubjectChange = z.infer<typeof subjectChange>
export type FlowChangeB =
  ({ kind: 'offer' } & OfferChange) | ({ kind: 'subject' } & SubjectChange)

export function changeOf(kind: unknown, change: unknown): FlowChangeB | null {
  if (kind === 'offer') {
    const read = offerChange.safeParse(change)
    return read.success ? { kind, ...read.data } : null
  }
  if (kind === 'subject') {
    const read = subjectChange.safeParse(change)
    return read.success ? { kind, ...read.data } : null
  }
  return null
}

const escaped = (words: string) => words.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
/** The code on its own: not a part of a longer one. */
const codeIn = (code: string, flags: string) =>
  new RegExp(`(?<![A-Za-z0-9])${escaped(code)}(?![A-Za-z0-9])`, flags)
/**
 * The code where a link applies it: ".../discount/CODE" or "...=CODE". A
 * page of the store that is named like the code stays as it is.
 */
const codeApplied = (code: string, flags: string) =>
  new RegExp(`(?<=/discount/|=)${escaped(code)}(?![A-Za-z0-9])`, flags)
const sign = '(?:\\s|&nbsp;|&#160;)*(?:%|&#37;|&percnt;|per\\s?cent\\b)'
/** "15%", "15 %", "15 percent"; never the 15% in "115%" or "1.15%". */
const percentIn = (percent: number, flags: string) =>
  new RegExp(`(?<![\\d.,])${percent}(?=${sign})`, flags)

/** Percents written as a word: GROS cannot change those for sure. */
const spelled: Record<number, string> = {
  5: 'five|fünf|cinq|cinco|cinque|vijf',
  10: 'ten|zehn|dix|diez|dez|dieci|tien',
  15: 'fifteen|fünfzehn|quinze|quince|quindici|vijftien',
  20: 'twenty|zwanzig|vingt|veinte|vinte|venti|twintig',
  25: 'twenty[\\s-]?five|fünfundzwanzig|vingt-cinq|veinticinco|venticinque',
  30: 'thirty|dreißig|trente|treinta|trinta|trenta|dertig',
  40: 'forty|vierzig|quarante|cuarenta|quarenta|quaranta|veertig',
  50: 'fifty|half|fünfzig|halb|moitié|cincuenta|mitad|cinquanta|vijftig'
}
/** What may follow a percent that is the offer: "15% off", "15%.", "15% on". */
const offerAfter =
  /^[^\p{L}\p{N}\n]*(?:\n|$|(?:off|discount|savings?|less|extra|on|with|when|for|using|today|now|and|at|to|if|is|this|your|sitewide|everything|all|code|coupon|welcome|until|till|rabatt|nachlass|auf|mit|de|descuento|dto|réduction|remise|di|sconto|korting|desconto)(?![\p{L}\p{N}]))/iu

const swapWords = (words: string, { from, to }: OfferChange) =>
  words
    .replace(codeIn(from.code, 'g'), to.code)
    .replace(percentIn(from.percent, 'gi'), String(to.percent))

const plainWords = (words: string) =>
  words
    .replace(/&(?:nbsp|#160|zwnj|#8204|#847);/gi, ' ')
    .replace(/&(?:pound|#163);/gi, '£')
    .replace(/&(?:euro|#8364);/gi, '€')
    .replace(/&(?:dollar|#36);/gi, '$')
    .replace(/&(?:percnt|#37);/gi, '%')

/** The old offer is in these words in a way GROS cannot change for sure. */
function unsure(raw: string, { from }: OfferChange): boolean {
  const words = plainWords(raw)
  const word = spelled[from.percent]
  if (word && new RegExp(`(?<!\\p{L})(?:${word})(?!\\p{L})`, 'iu').test(words))
    return true
  // "15" that is no percent, "%15", "15 Prozent": the offer, or not?
  if (
    new RegExp(
      `(?<![\\p{L}\\d.,_-])${from.percent}(?!\\d|[.,]\\d)(?!${sign})`,
      'iu'
    ).test(words)
  )
    return true
  for (const m of words.matchAll(
    new RegExp(`${percentIn(from.percent, 'gi').source}${sign}`, 'gi')
  ))
    if (!offerAfter.test(words.slice(m.index + m[0].length))) return true
  // "back15": the same code for a reader, but maybe only a word.
  return (
    words.replace(codeIn(from.code, 'g'), '').search(codeIn(from.code, 'i')) >=
    0
  )
}

/**
 * A price with the old percent already taken off ("$48, now $40.80", "you
 * save $7.20"): code cannot tell which price to work out again.
 */
function takenOff(raw: string, percent: number) {
  const money =
    '(?:[$€£¥₹]|\\b(?:USD|EUR|GBP|CAD|AUD|NZD|CHF|SEK|NOK|DKK)\\b|\\bkr\\b)'
  const number =
    '\\d{1,3}(?:[.,\\s]\\d{3})+(?:[.,]\\d{1,2})?|\\d+(?:[.,]\\d{1,2})?'
  const text = plainWords(raw)
  // Each side by itself: "BACK15 $48" is $48, whatever stands before it.
  const prices = [
    ...text.matchAll(new RegExp(`${money}\\s?(${number})(?!\\d)`, 'gi')),
    ...text.matchAll(
      new RegExp(`(?<![\\p{L}\\d.,])(${number})\\s?${money}`, 'giu')
    )
  ].map((m) => {
    const said = m[1]!.replace(/\s/g, '')
    const cents = /[.,](\d{1,2})$/.exec(said)
    const whole = cents ? said.slice(0, cents.index) : said
    return Number(`${whole.replace(/[.,]/g, '')}.${cents?.[1] ?? '0'}`)
  })
  return prices.some((full) =>
    [full * (1 - percent / 100), full * (percent / 100)].some((part) =>
      prices.some(
        (p) =>
          p < full &&
          (Math.abs(p - part) < 0.011 ||
            (Number.isInteger(p) && p > 1 && p === Math.round(part)))
      )
    )
  )
}

export type SwapProblem = 'left' | 'picture' | 'price'
/** The same line (a subject, a text) with the other offer. */
export function swapLine(
  line: string,
  change: OfferChange
): { words: string } | { problem: SwapProblem } {
  if (unsure(line, change)) return { problem: 'left' }
  if (takenOff(line, change.from.percent)) return { problem: 'price' }
  // A link in a text applies the code as well; the code itself is a word.
  return {
    words: swapWords(
      line.replace(codeApplied(change.from.code, 'gi'), change.to.code),
      change
    )
  }
}

/** A style block, a tag (also Outlook's own comments' ends), or words. */
const pieces =
  /<style\b[\s\S]*?<\/style\s*>|<!--\[if[^\]]*\]>(?:<!-->)?|<!(?:--)?\s*<!\[endif\]-->|<!\[endif\]-->|<!--[\s\S]*?-->|<(?:"[^"]*"|'[^']*'|[^'">])*>|[^<]+|</gi
/** The parts of a tag that a reader sees, or that apply the code. */
const seen = /(\s(?:alt|title|aria-label|href)\s*=\s*)("[^"]*"|'[^']*')/gi

/** The same HTML with the other offer; or why that cannot be done safely. */
export function swapOffer(
  html: string,
  change: OfferChange
): { html: string; changed: boolean } | { problem: SwapProblem } {
  const { from, to } = change
  let problem: SwapProblem | null = null
  let before = ''
  let after = ''
  const swapped = html.replace(pieces, (piece) => {
    if (/^<style\b/i.test(piece) || /^<!/.test(piece)) return piece
    if (!piece.startsWith('<')) {
      const words = swapWords(piece, change)
      before +=
        words === piece && !piece.trim() ? ' ' : piece.replace(/\n/g, ' ')
      after += words
      return words
    }
    // Between two blocks words do not run on; inside a line they may.
    if (/^<\/?(?:p|div|td|tr|table|br|h[1-6]|li|a|img)\b/i.test(piece)) {
      before += '\n'
      after += '\n'
    }
    const made = piece.replace(seen, (_, name: string, value: string) => {
      if (/href/i.test(name))
        return name + value.replace(codeApplied(from.code, 'gi'), to.code)
      const words = value.slice(1, -1)
      // The old offer is drawn in the picture itself.
      if (
        /^<img\b/i.test(piece) &&
        /alt/i.test(name) &&
        swapWords(words, change) !== words
      )
        problem ??= 'picture'
      if (unsure(words, change)) problem ??= 'left'
      return name + value[0] + swapWords(words, change) + value[0]
    })
    // A link without quotes keeps the old code.
    if (codeApplied(from.code, 'i').test(made)) problem ??= 'left'
    return made
  })
  if (problem) return { problem }
  // "15" and "%" in two tags, or a code cut in two: the old offer still shows.
  if (
    unsure(before, change) ||
    swapWords(after, change) !== after ||
    codeIn(from.code, 'i').test(after)
  )
    return { problem: 'left' }
  if (takenOff(before, from.percent)) return { problem: 'price' }
  return { html: swapped, changed: swapped !== html }
}

/** The percents and amounts of a line, each as one word: "15%", "$48". */
export const offerNumbers = (line: string) =>
  (
    plainWords(line).match(
      /[$€£]\s?\d[\d.,]*|\d[\d.,]*\s?(?:%|percent\b|[$€£])/gi
    ) ?? []
  ).map((n) =>
    n
      .toLowerCase()
      .replace('percent', '%')
      .replace(/\s/g, '')
      .replace(/[.,]+(?=\D|$)/, '')
  )

/** A message as a flow has it; the parts version B may change. */
export type Letter = {
  position: number
  channel?: 'text'
  subject: string | null
  preview: string | null
  html: string | null
  text?: string | null
}

const words: Record<SwapProblem, string> = {
  picture:
    'A picture in this flow shows the discount, so GROS cannot change it for version B.',
  left: 'GROS cannot be sure to change every place that shows the discount, so it makes no version B.',
  price:
    'This flow shows a price with the discount already taken off, so GROS cannot change it for version B.'
}

/** The words of an email. */
const shown = (html: string | null) =>
  [...(html ?? '').matchAll(pieces)]
    .map(([piece]) => (piece.startsWith('<') ? ' ' : piece))
    .join('')

const carries = (m: Letter, code: string) =>
  codeIn(code, '').test(`${shown(m.html)} ${m.text ?? ''}`) ||
  codeApplied(code, 'i').test(`${m.html ?? ''} ${m.text ?? ''}`)

/** Version B of every message, in the same order; or why there is none. */
export function versionB<T extends Letter>(
  messages: readonly T[],
  change: FlowChangeB
): { messages: T[] } | { problem: string } {
  if (change.kind === 'subject') {
    const first = messages.find((m) => m.channel !== 'text')
    if (!first) return { problem: 'This flow has no email.' }
    if (first.subject?.trim() === change.subject)
      return { problem: 'Both versions have the same subject.' }
    // Also when the flow's offer was changed after the test was made.
    const known = new Set(
      offerNumbers(`${first.subject} ${first.preview} ${shown(first.html)}`)
    )
    const promised = offerNumbers(`${change.subject} ${change.preview}`).find(
      (n) => !known.has(n)
    )
    if (promised)
      return { problem: `Version B says ${promised}, but the email does not.` }
    return {
      messages: messages.map((m) =>
        m === first
          ? { ...m, subject: change.subject, preview: change.preview }
          : m
      )
    }
  }
  let changed = false
  const made: T[] = []
  for (const m of messages) {
    const html = m.html === null ? null : swapOffer(m.html, change)
    if (html && 'problem' in html) return { problem: words[html.problem] }
    const lines = [m.subject, m.preview, m.text ?? null].map((line) =>
      line === null ? null : swapLine(line, change)
    )
    const failed = lines.find((line) => line && 'problem' in line)
    if (failed && 'problem' in failed) return { problem: words[failed.problem] }
    const [subject, preview, text] = lines.map((line) =>
      line && 'words' in line ? line.words : null
    )
    const next = {
      ...m,
      html: html ? html.html : null,
      subject: subject ?? null,
      preview: preview ?? null,
      ...(m.text ? { text: text ?? null } : {})
    }
    changed ||=
      !!html?.changed || next.text !== m.text || next.subject !== m.subject
    made.push(next)
  }
  // The code itself has to be in it: a percent alone cannot be used.
  const carried = messages.some((m) => carries(m, change.from.code))
  return changed && carried
    ? { messages: made }
    : { problem: `No message of this flow has the code ${change.from.code}.` }
}

/** Which of these codes the flow's messages carry now. */
export function codesIn<C extends { code: string }>(
  messages: readonly Letter[],
  codes: readonly C[]
): C[] {
  return codes.filter(({ code }) => messages.some((m) => carries(m, code)))
}

export const offerWords = ({ code, percent }: OfferChange['from']) =>
  `${percent}% off (${code})`
