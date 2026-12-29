import { parse, type DefaultTreeAdapterTypes as T } from 'parse5'
import { z } from 'zod'

/**
 * FLOW-EDIT-001: changes to the store's own email, made in its source. The
 * email is only read as a tree; every change replaces a piece of the text
 * it came from, so its tables, Outlook parts and Klaviyo tags stay exactly
 * as they were. The AI only names a piece and what it becomes: it never
 * writes HTML. Pure.
 */
export const emailEdit = z.discriminatedUnion('do', [
  /** Other words in one piece of text. */
  z.object({
    do: z.literal('words'),
    at: z.int().min(0),
    from: z.string().max(4000),
    to: z.string().trim().min(1).max(2000)
  }),
  /** Takes a piece of text, a picture or a link out, with its empty box. */
  z.object({
    do: z.literal('hide'),
    of: z.enum(['words', 'picture', 'link']),
    at: z.int().min(0),
    from: z.string().max(4000)
  }),
  /** Where a link or button goes. */
  z.object({
    do: z.literal('link'),
    at: z.int().min(0),
    from: z.string().max(4000),
    to: z.string().max(1000)
  }),
  /** One colour everywhere, or only behind one button. */
  z.object({
    do: z.literal('color'),
    link: z.int().min(0).nullable(),
    from: z.string().max(7),
    to: z.string().regex(/^#[0-9a-f]{6}$/i)
  })
])
export type EmailEdit = z.infer<typeof emailEdit>

export type Piece = { at: number; text: string }
export type Picture = { at: number; alt: string; file: string; from: string }
export type LinkPiece = {
  at: number
  words: string
  to: string
  /** The colour behind it, when it is a button with one. */
  color: string | null
}
export type EmailPieces = {
  words: Piece[]
  pictures: Picture[]
  links: LinkPiece[]
  /** The colours the email uses, most used first. */
  colors: string[]
}

const quiet = new Set(['style', 'script', 'title', 'head', 'template'])
const tagsOf = (text: string) =>
  text.match(/\{\{[\s\S]*?\}\}|\{%[\s\S]*?%\}/g) ?? []
const bare = (text: string) =>
  text.replace(/\{\{[\s\S]*?\}\}|\{%[\s\S]*?%\}/g, '')
const tidy = (text: string) => text.replace(/\s+/g, ' ').trim()
const el = (node: T.Node): T.Element | null =>
  'tagName' in node ? (node as T.Element) : null
const attr = (e: T.Element, name: string) =>
  e.attrs.find((a) => a.name === name)?.value ?? ''
const hex = /#(?:[0-9a-f]{6}|[0-9a-f]{3})\b/gi
const long = (color: string) =>
  color.length === 4
    ? `#${[...color.slice(1)].map((c) => c + c).join('')}`.toLowerCase()
    : color.toLowerCase()

type Tree = {
  words: { node: T.TextNode; start: number; end: number; text: string }[]
  pictures: T.Element[]
  links: T.Element[]
  comments: { start: number; end: number }[]
}
function read(html: string): Tree {
  const tree: Tree = { words: [], pictures: [], links: [], comments: [] }
  const document = parse(html, {
    sourceCodeLocationInfo: true,
    scriptingEnabled: false
  })
  const stack: T.Node[] = [document]
  while (stack.length) {
    const node = stack.pop()!
    const place = node.sourceCodeLocation
    if (node.nodeName === '#text' && place) {
      const { value } = node as T.TextNode
      // Something to read, not only a Klaviyo tag or a mark.
      if (/[\p{L}\p{N}]/u.test(bare(value)))
        tree.words.push({
          node: node as T.TextNode,
          start: place.startOffset,
          end: place.endOffset,
          text: tidy(value)
        })
    } else if (node.nodeName === '#comment' && place)
      tree.comments.push({ start: place.startOffset, end: place.endOffset })
    const e = el(node)
    if (e && quiet.has(e.tagName)) {
      // Only the page's own head is looked past, not what follows it.
      if (e.tagName !== 'head') continue
    }
    if (e?.tagName === 'img' && place && attr(e, 'src')) tree.pictures.push(e)
    if (e?.tagName === 'a' && place && attr(e, 'href')) tree.links.push(e)
    if ('childNodes' in node) stack.push(...[...node.childNodes].reverse())
  }
  const by = (a: T.Element, b: T.Element) =>
    a.sourceCodeLocation!.startOffset - b.sourceCodeLocation!.startOffset
  tree.words.sort((a, b) => a.start - b.start)
  tree.pictures.sort(by)
  tree.links.sort(by)
  return tree
}

const wordsIn = (node: T.Node): string =>
  node.nodeName === '#text'
    ? (node as T.TextNode).value
    : 'childNodes' in node && !quiet.has(node.nodeName)
      ? node.childNodes.map(wordsIn).join('')
      : ''

/** The box with a colour a button sits in: itself, or up to three around it. */
function button(html: string, link: T.Element) {
  let node: T.ParentNode | null = link
  for (let up = 0; node && up < 4; up++) {
    const e = el(node)
    if (!e || ['body', 'html'].includes(e.tagName)) return null
    const tag = e.sourceCodeLocation?.startTag ?? e.sourceCodeLocation
    if (tag) {
      const source = html.slice(tag.startOffset, tag.endOffset)
      const found =
        /background(?:-color)?\s*:\s*(#(?:[0-9a-f]{6}|[0-9a-f]{3})\b)/i.exec(
          source
        ) ?? /bgcolor\s*=\s*["']?(#(?:[0-9a-f]{6}|[0-9a-f]{3})\b)/i.exec(source)
      if (found)
        return { start: tag.startOffset, end: tag.endOffset, color: found[1]! }
    }
    // Only this link inside: its box is the button's, not a whole row's.
    const around: T.ParentNode | null =
      'parentNode' in node ? node.parentNode : null
    if (!around || tidy(wordsIn(around)) !== tidy(wordsIn(link))) return null
    node = around
  }
  return null
}

/** What can be changed in an email, each with its number. */
export function piecesOf(html: string): EmailPieces {
  const tree = read(html)
  const used = new Map<string, number>()
  for (const [color] of html.matchAll(hex))
    used.set(long(color), (used.get(long(color)) ?? 0) + 1)
  return {
    words: tree.words.map(({ text }, at) => ({ at, text })),
    pictures: tree.pictures.map((e, at) => ({
      at,
      alt: tidy(attr(e, 'alt')).slice(0, 200),
      file: (attr(e, 'src').split(/[?#]/)[0]!.split('/').at(-1) ?? '').slice(
        0,
        80
      ),
      from: attr(e, 'src').slice(0, 4000)
    })),
    links: tree.links.map((e, at) => ({
      at,
      words: tidy(wordsIn(e)).slice(0, 200),
      to: attr(e, 'href').slice(0, 4000),
      color: ((c) => (c ? long(c) : null))(button(html, e)?.color)
    })),
    colors: [...used]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 12)
      .map(([color]) => color)
  }
}

export class EditRefused extends Error {
  constructor(
    /** `moved`: the email is not the one this was asked for. */
    readonly why: 'moved' | 'tags' | 'needed' | 'link' | 'boxes'
  ) {
    super(why)
  }
}

/** Klaviyo's tags are the same ones, whatever words stand around them. */
export function sameTags(from: string, to: string) {
  const sorted = (text: string) =>
    tagsOf(text)
      .map((t) => t.replace(/\s+/g, ' '))
      .sort()
      .join('\n')
  // A half tag would break the whole email when Klaviyo sends it.
  return sorted(from) === sorted(to) && !/\{\{|\}\}|\{%|%\}/.test(bare(to))
}

const escaped = (text: string) =>
  text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\u00a0/g, '&nbsp;')
/** New words as source, with every tag exactly as the email wrote it. */
function asSource(to: string, source: string) {
  const own = tagsOf(source)
  let html = ''
  let at = 0
  for (const match of to.matchAll(/\{\{[\s\S]*?\}\}|\{%[\s\S]*?%\}/g)) {
    html += escaped(to.slice(at, match.index))
    const plain = match[0].replace(/\s+/g, ' ')
    const mine = own.findIndex(
      (t) =>
        t
          .replace(/&gt;/g, '>')
          .replace(/&lt;/g, '<')
          .replace(/&quot;/g, '"')
          .replace(/&#0?39;/g, "'")
          .replace(/&nbsp;/g, '\u00a0')
          .replace(/&amp;/g, '&')
          .replace(/\s+/g, ' ') === plain
    )
    if (mine < 0) throw new EditRefused('tags')
    html += own.splice(mine, 1)[0]
    at = match.index + match[0].length
  }
  return html + escaped(to.slice(at))
}

const needed = (text: string) =>
  /\{%|unsubscribe|manage_preferences|organization/i.test(text)
/** Nothing to see in it. */
const blank = (node: T.Node): boolean =>
  node.nodeName === '#text'
    ? !(node as T.TextNode).value.replace(/[\s\u00a0\u200b-\u200d\ufeff]/g, '')
    : node.nodeName === '#comment'
      ? true
      : el(node)?.tagName !== 'img' &&
        'childNodes' in node &&
        node.childNodes.every(blank)

/** A piece with every box around it that holds nothing else. */
function boxOf(node: T.ChildNode): { start: number; end: number } {
  let target: T.ChildNode = node
  for (;;) {
    const parent: T.ParentNode | null = target.parentNode
    const e = parent && el(parent)
    if (!e || ['body', 'html'].includes(e.tagName)) break
    if (!e.childNodes.every((c) => c === target || blank(c))) break
    target = e as T.ChildNode
  }
  // A cell beside others keeps its place, or the row would fall apart.
  const tag = el(target)?.tagName
  const place = target.sourceCodeLocation
  if (!place) throw new EditRefused('boxes')
  if (!el(target) || tag === 'img' || tag === 'br')
    return { start: place.startOffset, end: place.endOffset }
  const { startTag, endTag } = place as {
    startTag?: { endOffset: number }
    endTag?: { startOffset: number }
  }
  if (!startTag || !endTag) throw new EditRefused('boxes')
  return tag === 'td' || tag === 'th' || tag === 'tbody'
    ? { start: startTag.endOffset, end: endTag.startOffset }
    : { start: place.startOffset, end: place.endOffset }
}

type Cut = { start: number; end: number; to: string }

const middle = (a: { start: number; end: number }) => (a.start + a.end) / 2
/**
 * Outlook's own copies of a button stand in comments before or after it.
 * With two buttons that say the same, each copy is of the nearest one.
 */
function copiesOf(
  html: string,
  tree: Tree,
  holds: (comment: string) => boolean,
  /** Everything that says the same, and which of it is meant. */
  alike: { start: number; end: number }[],
  mine: { start: number; end: number }
) {
  return tree.comments.filter((c) => {
    const inside = html.slice(c.start, c.end)
    if (!/^<!--\[if [^\]]*mso/i.test(inside) || !holds(inside)) return false
    const far = (a: { start: number; end: number }) =>
      Math.abs(middle(a) - middle(c))
    return alike.every((a) => far(mine) <= far(a))
  })
}
const placeOf = (e: T.Element) => ({
  start: e.sourceCodeLocation!.startOffset,
  end: e.sourceCodeLocation!.endOffset
})

/** The email with every edit made; throws `EditRefused` on one that cannot. */
export function editEmail(html: string, edits: readonly EmailEdit[]): string {
  const tree = read(html)
  const cuts: Cut[] = []
  const hrefOf = (e: T.Element) => {
    const place = e.sourceCodeLocation!.attrs?.href
    const source = place && html.slice(place.startOffset, place.endOffset)
    return source?.replace(/^href\s*=\s*["']?|["']$/gi, '') ?? ''
  }
  const linkCopies = (link: T.Element) => {
    const href = hrefOf(link)
    return href
      ? copiesOf(
          html,
          tree,
          (c) => c.includes(`"${href}"`),
          tree.links.filter((l) => hrefOf(l) === href).map(placeOf),
          placeOf(link)
        )
      : []
  }
  /** Changes inside one comment, made together. */
  const copies = new Map<number, { end: number; text: string }>()
  const inCopy = (
    c: { start: number; end: number },
    how: (text: string) => string
  ) =>
    copies.set(c.start, {
      end: c.end,
      text: how(copies.get(c.start)?.text ?? html.slice(c.start, c.end))
    })
  const swaps: { from: string; to: string }[] = []
  // The last word on a piece counts.
  const last = new Map<string, EmailEdit>()
  for (const e of edits) {
    const key =
      e.do === 'color'
        ? `color:${e.link ?? 'all'}:${long(e.from)}`
        : e.do === 'link'
          ? `link:${e.at}`
          : `${e.do === 'hide' ? e.of : 'words'}:${e.at}`
    last.delete(key)
    last.set(key, e)
  }
  for (const e of last.values()) {
    if (e.do === 'color') {
      if (e.link === null) {
        swaps.push({ from: long(e.from), to: e.to })
        continue
      }
      const link = tree.links[e.link]
      const box = link && button(html, link)
      if (!box || long(box.color) !== long(e.from))
        throw new EditRefused('moved')
      cuts.push({
        start: box.start,
        end: box.end,
        to: html
          .slice(box.start, box.end)
          .replace(hex, (c) => (long(c) === long(e.from) ? e.to : c))
      })
      for (const c of linkCopies(link))
        inCopy(c, (text) =>
          text.replace(hex, (x) => (long(x) === long(e.from) ? e.to : x))
        )
      continue
    }
    if (e.do === 'link') {
      const link = tree.links[e.at]
      if (!link || attr(link, 'href').slice(0, 4000) !== e.from)
        throw new EditRefused('moved')
      if (needed(e.from) || !/^https:\/\/[^\s"'<>{}]+$/i.test(e.to))
        throw new EditRefused('link')
      const place = link.sourceCodeLocation!.attrs?.href
      if (!place) throw new EditRefused('boxes')
      cuts.push({
        start: place.startOffset,
        end: place.endOffset,
        to: `href="${e.to.replace(/&/g, '&amp;')}"`
      })
      for (const c of linkCopies(link))
        inCopy(c, (text) =>
          text
            .split(`"${hrefOf(link)}"`)
            .join(`"${e.to.replace(/&/g, '&amp;')}"`)
        )
      continue
    }
    if (e.do === 'words') {
      const piece = tree.words[e.at]
      if (!piece || piece.text !== e.from) throw new EditRefused('moved')
      if (!sameTags(piece.text, e.to)) throw new EditRefused('tags')
      const source = html.slice(piece.start, piece.end)
      const lead = /^\s*/.exec(source)![0]
      const tail = /\s*$/.exec(source)![0]
      const to = asSource(tidy(e.to), source)
      cuts.push({ start: piece.start, end: piece.end, to: lead + to + tail })
      const old = source.trim()
      if (old.length > 2)
        for (const c of copiesOf(
          html,
          tree,
          (text) => text.includes(old),
          tree.words.filter((w) => html.slice(w.start, w.end).trim() === old),
          piece
        ))
          inCopy(c, (text) => {
            // The words of the button, never the same letters in its address.
            const at = text.lastIndexOf(old)
            return text.slice(0, at) + to + text.slice(at + old.length)
          })
      continue
    }
    const node =
      e.of === 'words'
        ? tree.words[e.at]?.node
        : e.of === 'picture'
          ? tree.pictures[e.at]
          : tree.links[e.at]
    const now =
      e.of === 'words'
        ? tree.words[e.at]?.text
        : node &&
          attr(node as T.Element, e.of === 'picture' ? 'src' : 'href').slice(
            0,
            4000
          )
    if (!node || now !== e.from) throw new EditRefused('moved')
    const box = boxOf(node)
    // The way to unsubscribe and the store's address stay, by law.
    if (needed(html.slice(box.start, box.end))) throw new EditRefused('needed')
    cuts.push({ ...box, to: '' })
    const link = e.of === 'link' ? tree.links[e.at] : undefined
    // The whole button of Outlook goes with it.
    for (const c of link ? linkCopies(link) : [])
      if (/<\/v:\w+>/i.test(html.slice(c.start, c.end))) inCopy(c, () => '')
  }
  for (const [start, { end, text }] of copies)
    cuts.push({ start, end, to: text })
  // The widest first: what stands in a box that goes, goes with it.
  cuts.sort((a, b) => a.start - b.start || b.end - a.end)
  let out = ''
  let at = 0
  for (const cut of cuts) {
    if (cut.end <= at) continue
    if (cut.start < at) throw new EditRefused('boxes')
    out += html.slice(at, cut.start) + cut.to
    at = cut.end
  }
  out += html.slice(at)
  return swaps.length
    ? out.replace(hex, (c) => {
        const swap = swaps.find((s) => s.from === long(c))
        return swap ? swap.to : c
      })
    : out
}
