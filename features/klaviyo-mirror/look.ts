import { parse, type DefaultTreeAdapterTypes as T } from 'parse5'

/** How an email looks to its reader: a plain letter, or a designed one. */
export type EmailLook = 'text' | 'design'

/** Up to this size (px) a picture is an icon, such as a social link. */
const iconPx = 64
/** Up to this width (px) one picture can be the logo above a letter. */
const logoPx = 240
/** Letters from this size (px) on are a headline of a design. */
const headlinePx = 28
/** Fewer characters than this say nothing about the email. */
const enoughWords = 20

const unseen = new Set(['head', 'script', 'style', 'template', 'title'])

/** Letter sizes a `<style>` gives to a tag or a class, phones left out. */
function styledSizes(html: string) {
  const sizes = new Map<string, number>([['h1', 32]])
  for (const [, css] of html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)) {
    const rules = css!.replace(
      /@media[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/gi,
      ''
    )
    for (const [, selectors, body] of rules.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const size = /(?:^|;)\s*font-size\s*:\s*(\d+(?:\.\d+)?)px/i.exec(body!)
      if (!size) continue
      for (const selector of selectors!.split(',')) {
        const last = selector
          .trim()
          .split(/[\s>]+/)
          .at(-1)!
        const name = /^(?:(h[1-6])|[a-z\d]*(\.[\w-]+))$/i.exec(last)
        if (name) sizes.set(name[1]?.toLowerCase() ?? name[2]!, Number(size[1]))
      }
    }
  }
  return sizes
}

const px = (value: string | undefined) => {
  const found = /^\s*(\d+(?:\.\d+)?)\s*(?:px)?\s*$/i.exec(value ?? '')
  return found ? Number(found[1]) : null
}

function facts(element: T.Element) {
  const attr = new Map(element.attrs.map((a) => [a.name, a.value]))
  const style = new Map(
    (attr.get('style') ?? '').split(';').flatMap((rule) => {
      const at = rule.indexOf(':')
      return at < 1
        ? []
        : [[rule.slice(0, at).trim().toLowerCase(), rule.slice(at + 1).trim()]]
    }) as [string, string][]
  )
  return { attr, style }
}

/**
 * CAMP-LOOK-001: whether an email is plain text or a design, from its HTML.
 * Text: words, links and a button, with at most a logo and small icons. Any
 * other picture, a picture behind the words or a big headline is a design.
 * Null when it has too little to tell: never a guess.
 */
export function emailLook(html: string, truncated = false): EmailLook | null {
  if (!html.trim()) return null
  const sizes = styledSizes(html)
  let words = 0
  let small = 0
  // A list, not recursion: a template nested thousands deep is still read.
  const waiting: { node: T.Node; big: boolean }[] = [
    { node: parse(html), big: false }
  ]
  while (waiting.length) {
    const { node, big: within } = waiting.pop()!
    if (node.nodeName === '#text') {
      const said = (node as T.TextNode).value
        .replace(/\{%[^%]{0,400}%\}|\{\{[^}]{0,400}\}\}/g, '')
        .replace(/[\p{Cc}\p{Cf}\u034f\s]+/gu, '').length
      if (said && within) return 'design'
      words += said
      continue
    }
    if (unseen.has(node.nodeName)) continue
    let big = within
    if ('attrs' in node) {
      const { attr, style } = facts(node)
      if (style.get('display')?.startsWith('none')) continue
      // GROS's own letter (features/letter/render.ts), also with a photo.
      if (attr.get('class')?.split(/\s+/).includes('gr-letter')) return 'text'
      if (
        attr.get('background')?.trim() ||
        /url\(\s*['"]?[^'")\s]/i.test(
          `${style.get('background') ?? ''} ${style.get('background-image') ?? ''}`
        )
      )
        return 'design'
      const size =
        px(style.get('font-size')) ??
        (attr.get('class') ?? '')
          .split(/\s+/)
          .map((name) => sizes.get(`.${name}`))
          .find((found) => found !== undefined) ??
        sizes.get(node.nodeName) ??
        null
      if (size !== null) big = size >= headlinePx
      if (node.nodeName === 'img') {
        const width = px(attr.get('width')) ?? px(style.get('width'))
        const height = px(attr.get('height')) ?? px(style.get('height'))
        const least = Math.min(width ?? Infinity, height ?? Infinity)
        // A tracking pixel or a line.
        if (least <= 2) continue
        if (width !== null && width <= iconPx) continue
        const logo =
          (width !== null && width <= logoPx) ||
          (height !== null && height <= iconPx) ||
          /\blogo\b/i.test(
            `${attr.get('alt') ?? ''} ${(attr.get('src') ?? '').replace(/[_\d]/g, ' ')}`
          )
        if (!logo || ++small > 1) return 'design'
        continue
      }
    }
    if ('childNodes' in node)
      for (let i = node.childNodes.length - 1; i >= 0; i--)
        waiting.push({ node: node.childNodes[i]!, big })
  }
  // The part that was cut off could still hold a picture.
  return words >= enoughWords && !truncated ? 'text' : null
}
