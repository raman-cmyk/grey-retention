import { parse, type DefaultTreeAdapterTypes as T } from 'parse5'

/** The most characters of one email the reader is given. */
export const maxEmailWords = 1_500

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
