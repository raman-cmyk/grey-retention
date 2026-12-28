import { parse, type DefaultTreeAdapterTypes as T } from 'parse5'

/** The most characters of one email that are kept. */
export const maxEmailWords = 4_000

const unseen = new Set([
  'script',
  'style',
  'head',
  'title',
  'template',
  'noscript',
  'svg'
])

/**
 * ANGLE-001: what one sent email says, for the angle reader: its text and
 * the words on its pictures (alt text), without Klaviyo's tags, links and
 * the footer. Only read for the answer, never stored.
 */
export function emailWords(html: string, plain: string | null = null) {
  const parts: string[] = []
  // A list, not recursion: a template nested thousands deep is still read.
  const waiting: T.Node[] = [parse(html.slice(0, 200_000))]
  while (waiting.length) {
    const node = waiting.pop()!
    if (node.nodeName === '#text') {
      parts.push((node as T.TextNode).value)
      continue
    }
    if (unseen.has(node.nodeName)) continue
    if (node.nodeName === 'img') {
      const alt = (node as T.Element).attrs.find((a) => a.name === 'alt')
      if (alt) parts.push(alt.value)
      continue
    }
    if ('childNodes' in node)
      for (let i = node.childNodes.length - 1; i >= 0; i--)
        waiting.push(node.childNodes[i]!)
  }
  const read = clean(parts.join(' '))
  const words = read.length >= 80 ? read : clean(plain ?? '') || read
  // The footer (how to leave, the address) says nothing about the product.
  const footer = words.search(
    /\b(?:unsubscribe|no longer want|manage (?:your )?preferences|all rights reserved|view (?:this email )?in (?:your )?browser)\b/i
  )
  return (footer > words.length * 0.4 ? words.slice(0, footer) : words)
    .slice(0, maxEmailWords)
    .trim()
}

const clean = (text: string) =>
  text
    .replace(/\{%[^%]{0,400}%\}|\{\{[^}]{0,400}\}\}/g, ' ')
    .replace(/https?:\/\/\S{1,2000}/gi, ' ')
    .replace(/[\p{L}\p{N}._%+-]{1,64}@[\p{L}\p{N}.-]{1,120}/gu, ' ')
    .replace(/[\p{Cc}\p{Cf}\u034f\s]+/gu, ' ')
    .trim()

/** This many words in a row, said again by other emails, are a repeat. */
const run = 5
const bare = (word: string) =>
  word.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')

/**
 * ANGLE-006: splits each email's words into its own and those it repeats
 * from several others of the store (a slogan, a product block, a sale line).
 * A slogan under every email is not each one's reason to buy, and the reader
 * takes it for one when it sees them together. Copies of one email count
 * once, and an email with hardly a word of its own is left whole.
 */
export function splitRepeats(
  texts: readonly string[]
): { own: string; repeats: string }[] {
  const emails = texts.map((text) => {
    const words = text.split(' ').filter(Boolean)
    return { words, keys: words.map(bare) }
  })
  const at = (keys: string[], i: number) => keys.slice(i, i + run).join(' ')
  const seen = new Map<string, number>()
  const different = new Map(emails.map((e) => [e.keys.join(' '), e.keys]))
  for (const keys of different.values())
    for (const said of new Set(keys.map((_, i) => at(keys, i))))
      seen.set(said, (seen.get(said) ?? 0) + 1)
  const several = Math.max(3, Math.ceil(different.size / 4))
  return emails.map(({ words, keys }) => {
    const repeated = new Set<number>()
    for (let i = 0; i + run <= keys.length; i++)
      if (seen.get(at(keys, i))! >= several)
        for (let w = i; w < i + run; w++) repeated.add(w)
    const own = words.filter((_, i) => !repeated.has(i))
    if (own.length < Math.max(10, words.length / 5))
      return { own: words.join(' '), repeats: '' }
    // A slash where one repeat ends and the next begins.
    const repeats = words.flatMap((word, i) =>
      !repeated.has(i) ? [] : repeated.has(i - 1) ? [word] : ['/', word]
    )
    return {
      own: own.join(' '),
      repeats: repeats.join(' ').replace(/^\/ /, '')
    }
  })
}

/** Whether `line` is said in `text`, whatever its capitals and signs. */
export function saidIn(line: string, text: string) {
  const keys = (value: string) =>
    ` ${value.split(/\s+/).map(bare).filter(Boolean).join(' ')} `
  const said = keys(line)
  return said.trim() !== '' && keys(text).includes(said)
}
