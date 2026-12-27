import { parse, type DefaultTreeAdapterTypes as T } from 'parse5'
import { hiddenChars } from '@/features/assembly/assemble'

/**
 * FLOW-102: the product a reader left in their cart. Claude designs the
 * email with one real catalog product as a stand-in and marks the parts that
 * change per reader with `data-gros-cart`. GROS then fills those parts: the
 * stand-in for a preview, or plain words when nothing is known about the
 * reader's product. Writing Klaviyo's own event fields belongs to the step
 * that saves the flow, once a real event has been read.
 *
 * Edits are made at the marked places only; every other byte of the email
 * stays as Claude wrote and GROS checked it.
 */
export const cartMarker = 'data-gros-cart'
export const cartFields = ['image', 'name', 'price', 'link'] as const
export type CartField = (typeof cartFields)[number]

type Span = { start: number; end: number }
export type CartPart = Span & {
  field: string
  tag: string
  /** What is between its tags; null for an element with no closing tag. */
  inner: Span | null
  attrs: Record<string, Span & { value: string }>
  /** Marked elements may hold words only, so GROS can swap them safely. */
  textOnly: boolean
  /** Its words as a reader sees them. */
  text: string
  /** A link that holds nothing but this element: it goes when this goes. */
  wrap: Span | null
}
export type CartScan = {
  parts: CartPart[]
  /** Every picture and link of the email, marked or not. */
  images: { src: string; field: string | null }[]
  links: { href: string; field: string | null }[]
  /** Descriptions of the pictures GROS does not swap. */
  alts: string[]
  /** What a reader reads, without the marked names and prices. */
  text: string
}

const words = (text: string) =>
  text
    .normalize('NFKC')
    .replace(/\s+/g, ' ')
    .replace(new RegExp(hiddenChars.source, 'g'), '')
    .trim()
const quiet = (node: T.ChildNode) =>
  node.nodeName === '#comment' ||
  (node.nodeName === '#text' && !(node as T.TextNode).value.trim())

export function scanCart(html: string): CartScan {
  const scan: CartScan = {
    parts: [],
    images: [],
    links: [],
    alts: [],
    text: ''
  }
  const read: string[] = []
  const walk = (nodes: T.ChildNode[], swapped: boolean) => {
    for (const node of nodes) {
      if (node.nodeName === '#text') {
        if (!swapped) read.push((node as T.TextNode).value)
        continue
      }
      if (!('tagName' in node)) continue
      const el = node as T.Element
      if (el.tagName === 'style' || el.tagName === 'script') continue
      const value = (name: string) =>
        el.attrs.find((a) => a.name === name)?.value
      const field = value(cartMarker) ?? null
      if (el.tagName === 'img') {
        scan.images.push({ src: value('src') ?? '', field })
        if (field !== 'image') scan.alts.push(value('alt') ?? '')
      }
      if (el.tagName === 'a')
        scan.links.push({ href: value('href') ?? '', field })
      const at = el.sourceCodeLocation
      if (field !== null && at) {
        const attrs: CartPart['attrs'] = {}
        for (const a of el.attrs) {
          const where = at.attrs?.[a.name]
          if (where)
            attrs[a.name] = {
              value: a.value,
              start: where.startOffset,
              end: where.endOffset
            }
        }
        const parent = el.parentNode as T.Element | null
        const around = parent?.sourceCodeLocation
        scan.parts.push({
          field,
          tag: el.tagName,
          start: at.startOffset,
          end: at.endOffset,
          inner:
            at.startTag && at.endTag
              ? { start: at.startTag.endOffset, end: at.endTag.startOffset }
              : null,
          attrs,
          textOnly: el.childNodes.every(
            (child) =>
              child.nodeName === '#text' || child.nodeName === '#comment'
          ),
          text: words(
            el.childNodes
              .map((child) =>
                child.nodeName === '#text' ? (child as T.TextNode).value : ''
              )
              .join('')
          ),
          wrap:
            parent?.tagName === 'a' &&
            around?.endTag &&
            parent.childNodes.every((child) => child === el || quiet(child))
              ? { start: around.startOffset, end: around.endOffset }
              : null
        })
      }
      walk(el.childNodes, swapped || field === 'name' || field === 'price')
    }
  }
  walk(parse(html, { sourceCodeLocationInfo: true }).childNodes, false)
  scan.text = words(read.join(' '))
  return scan
}
export const cartParts = (html: string) => scanCart(html).parts

const escapeText = (value: string) =>
  value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')

/**
 * The email as a reader gets it when nothing is known about their product:
 * no picture, no price, a general name and a link that still works. A null
 * `link` keeps the email's own links (the store's site is not known).
 */
export function fillCartBlock(
  html: string,
  fill: { name: string; link: string | null }
) {
  const edits: (Span & { text: string })[] = []
  for (const part of scanCart(html).parts) {
    if (part.field === 'name' && part.inner && part.textOnly)
      edits.push({ ...part.inner, text: escapeText(fill.name) })
    else if (part.field === 'link' && part.attrs.href && fill.link !== null)
      edits.push({
        start: part.attrs.href.start,
        end: part.attrs.href.end,
        text: `href="${escapeText(fill.link).replaceAll('"', '&quot;')}"`
      })
    else if (part.field === 'price' && part.inner && part.textOnly)
      edits.push({ start: part.start, end: part.end, text: '' })
    else if (part.field === 'image' && part.tag === 'img') {
      const gone = part.wrap ?? part
      edits.push({ start: gone.start, end: gone.end, text: '' })
    }
  }
  // An edit inside a part that is removed goes with it.
  const kept = edits.filter(
    (edit) =>
      !edits.some(
        (other) =>
          other !== edit &&
          other.start <= edit.start &&
          edit.end <= other.end &&
          other.end - other.start > edit.end - edit.start
      )
  )
  let out = html
  for (const edit of kept.sort((a, b) => b.start - a.start))
    out = out.slice(0, edit.start) + edit.text + out.slice(edit.end)
  return out
}
