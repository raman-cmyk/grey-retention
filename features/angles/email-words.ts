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
 * Elements inside a line of text; any other starts a new line. A `<br>` only
 * breaks a headline where it looks good.
 */
const inLine = new Set([
  ...['#text', 'a', 'abbr', 'b', 'big', 'br', 'code', 'em', 'font', 'i'],
  'label',
  ...['mark', 's', 'small', 'span', 'strike', 'strong', 'sub', 'sup', 'u']
])

/**
 * ANGLE-001: what one sent email says, for the angle reader: its text and
 * the words on its pictures (alt text), without Klaviyo's tags, links and
 * the footer. Each block is its own line. Only read for the answer, never
 * stored.
 */
export function emailWords(html: string, plain: string | null = null) {
  const lines: string[][] = [[]]
  const newLine = () => {
    if (lines.at(-1)!.length) lines.push([])
  }
  // A list, not recursion: a template nested thousands deep is still read.
  const waiting: (T.Node | null)[] = [parse(html.slice(0, 200_000))]
  while (waiting.length) {
    const node = waiting.pop()
    if (!node) {
      newLine()
      continue
    }
    if (node.nodeName === '#text') {
      lines.at(-1)!.push((node as T.TextNode).value)
      continue
    }
    if (unseen.has(node.nodeName)) continue
    const block = !inLine.has(node.nodeName)
    if (block) newLine()
    if (node.nodeName === 'img') {
      const alt = (node as T.Element).attrs.find((a) => a.name === 'alt')
      if (alt) lines.push([alt.value], [])
      continue
    }
    if (block) waiting.push(null)
    if ('childNodes' in node)
      for (let i = node.childNodes.length - 1; i >= 0; i--)
        waiting.push(node.childNodes[i]!)
  }
  const read = clean(lines.map((parts) => parts.join(' ')))
  const words =
    read.length >= 80 ? read : clean((plain ?? '').split(/\n\s*\n/)) || read
  // The footer (how to leave, the address) says nothing about the product.
  const footer = words.search(
    /\b(?:unsubscribe|no longer want|manage (?:your )?preferences|all rights reserved|view (?:this email )?in (?:your )?browser)\b/i
  )
  return (footer > words.length * 0.4 ? words.slice(0, footer) : words)
    .slice(0, maxEmailWords)
    .trim()
}

/** Plain lines, without tags, links and addresses. */
export const clean = (lines: readonly string[]) =>
  lines.map(cleanLine).filter(Boolean).join('\n')
const cleanLine = (text: string) =>
  text
    .replace(/\{%[^%]{0,400}%\}|\{\{[^}]{0,400}\}\}/g, ' ')
    .replace(/https?:\/\/\S{1,2000}/gi, ' ')
    .replace(/[\p{L}\p{N}._%+-]{1,64}@[\p{L}\p{N}.-]{1,120}/gu, ' ')
    .replace(/[\p{Cc}\p{Cf}\u034f\s]+/gu, ' ')
    .trim()
