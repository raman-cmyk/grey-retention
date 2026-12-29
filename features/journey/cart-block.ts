import { parse, type DefaultTreeAdapterTypes as T } from 'parse5'
import { hiddenChars } from '@/features/assembly/assemble'
import { klaviyoUtilityTag } from '@/features/blocks/klaviyo-tags'

/**
 * FLOW-102: the product a reader left (in their cart, at checkout, or only
 * looked at: the marks are the same for every flow). Claude designs the
 * email with one real catalog product as a stand-in and marks the parts that
 * change per reader with `data-gros-cart`. GROS then fills those parts: the
 * stand-in for a preview, or plain words when nothing is known about the
 * reader's product, or (FLOW-103, `tagCartBlock`) Klaviyo's own tags for the
 * fields the store's cart event really carries.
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
  /** The same with one line per block: a heading is not one with what follows. */
  lines: string
}

/** Tags inside a line; a break may stand in the middle of a sentence. */
const inline = new Set(
  'a abbr b big br em font i img mark s small span strong sub sup u'.split(' ')
)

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
    text: '',
    lines: ''
  }
  const read: string[] = []
  const walk = (nodes: T.ChildNode[], swapped: boolean) => {
    for (const node of nodes) {
      if (node.nodeName === '#text') {
        if (!swapped) read.push((node as T.TextNode).value.replace(/\s+/g, ' '))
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
      const block = !inline.has(el.tagName)
      if (block) read.push('\n')
      walk(el.childNodes, swapped || field === 'name' || field === 'price')
      if (block) read.push('\n')
    }
  }
  walk(parse(html, { sourceCodeLocationInfo: true }).childNodes, false)
  scan.text = words(read.join(' '))
  scan.lines = read.join(' ').split('\n').map(words).filter(Boolean).join('\n')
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

/**
 * The event's own field for each part, as the store sends it. `price` is a
 * number; `priceText` is a price already written out, such as "$48.00".
 */
export type CartTags = Partial<Record<CartField | 'priceText', string>>
/**
 * An event field GROS may name in a tag: letters, digits, spaces, "_"; or
 * (FLOW-108) a place inside the event, such as `extra.line_items.0.title`.
 */
const plainKey = /^[A-Za-z0-9_][A-Za-z0-9_ ]{0,59}$/
const pathKey =
  /^[A-Za-z][A-Za-z0-9_]{0,39}(?:\.(?:\d|[A-Za-z][A-Za-z0-9_]{0,39})){1,6}$/
export const isEventKey = (key: string) =>
  plainKey.test(key) || pathKey.test(key)
const plainName = /^[A-Za-z0-9 ]{1,40}$/
/** A link that can sit inside a tag: https, nothing a tag could end on. */
export const tagLink = (link: string) => {
  if (/[\s'"{}%<>\\]/.test(link) || link.length > 300) return false
  try {
    const url = new URL(link)
    return url.protocol === 'https:' && !url.username && !url.password
  } catch {
    return false
  }
}
const field = (key: string) =>
  pathKey.test(key) ? `event.${key}` : `event|lookup:'${key}'`
/** A price as the design writes it: "$48.00", "48,00 €", "USD 48". */
const priceShape = /^([^\d{}<>%]{0,6}?)\d[\d.,\u00a0 ]*?\d?([^\d{}<>%]{0,6})$/u

/**
 * FLOW-115: the link of a text: the reader's own page from the store's
 * event, or the store's site when the event has none. Null when it could not
 * be written safely.
 */
export const textLinkTag = (fields: CartTags, site: string): string | null =>
  !tagLink(site) || (fields.link && !isEventKey(fields.link))
    ? null
    : fields.link
      ? `{{ ${field(fields.link)}|default:'${site}' }}`
      : site

const footerTag = /^\{\{\s*organization\.(?:name|full_address)\s*\}\}$/

type Edit = Span & { text: string; rank: 0 | 1 | 2 }

/**
 * FLOW-103: the email as it is saved in Klaviyo. Each marked part gets the
 * store's own cart event field (`fields`, read from real events before
 * this is called); a part whose field the store does not send is filled as
 * in the plain version. A reader whose event lacks a value gets the general
 * name, the store's link, and no picture or price. Returns null when a
 * field name, the name or the link could not be written safely.
 */
export function tagCartBlock(
  html: string,
  fill: { fields: CartTags; name: string; link: string }
): string | null {
  const { fields } = fill
  if (
    !plainName.test(fill.name) ||
    !tagLink(fill.link) ||
    !Object.values(fields).every(isEventKey)
  )
    return null
  const nameTag = fields.name
    ? `{{ ${field(fields.name)}|default:'${fill.name}' }}`
    : fill.name
  const edits: Edit[] = []
  const put = (span: Span, text: string) =>
    edits.push({ ...span, text, rank: 0 })
  const only = (key: string, span: Span) => {
    edits.push({
      start: span.start,
      end: span.start,
      text: `{% if ${field(key)} %}`,
      rank: 1
    })
    edits.push({ start: span.end, end: span.end, text: '{% endif %}', rank: 2 })
  }
  for (const part of scanCart(html).parts) {
    // Words about the stand-in that a mail app shows on hover.
    if (part.attrs.title) put(part.attrs.title, '')
    if (part.field === 'name' && part.inner && part.textOnly)
      put(part.inner, nameTag)
    else if (part.field === 'link' && part.attrs.href)
      put(
        part.attrs.href,
        fields.link
          ? `href="{{ ${field(fields.link)}|default:'${fill.link}' }}"`
          : `href="${fill.link}"`
      )
    else if (part.field === 'price' && part.inner && part.textOnly) {
      const shape = fields.price ? priceShape.exec(part.text) : null
      if (fields.priceText && !fields.price) {
        put(part.inner, `{{ ${field(fields.priceText)} }}`)
        only(fields.priceText, part)
      } else if (!fields.price || !shape) put(part, '')
      else {
        put(
          part.inner,
          `${escapeText(shape[1]!)}{{ ${field(fields.price)}|floatformat:2 }}${escapeText(shape[2]!)}`
        )
        only(fields.price, part)
      }
    } else if (part.field === 'image' && part.tag === 'img') {
      const around = part.wrap ?? part
      if (!fields.image || !part.attrs.src) put(around, '')
      else {
        put(part.attrs.src, `src="{{ ${field(fields.image)} }}"`)
        if (part.attrs.alt) put(part.attrs.alt, `alt="${nameTag}"`)
        only(fields.image, around)
      }
    }
    // A marked part GROS cannot rewrite would keep showing the stand-in
    // product to every reader: the email is not saved like that.
    else return null
  }
  // An edit inside a part that is removed goes with it.
  const kept = edits.filter(
    (edit) =>
      !edits.some((other) =>
        other === edit || other.rank !== 0
          ? false
          : edit.rank === 0
            ? other.start <= edit.start &&
              edit.end <= other.end &&
              other.end - other.start > edit.end - edit.start
            : other.start < edit.start && edit.end < other.end
      )
  )
  // From the end; at one place, what replaces text first, then what opens
  // a condition, then what closes the one before it.
  let out = html
  for (const edit of kept.sort((a, b) => b.start - a.start || a.rank - b.rank))
    out = out.slice(0, edit.start) + edit.text + out.slice(edit.end)
  return out
}

/**
 * The Klaviyo tags of a saved flow email that are neither the footer's nor
 * the ones `tagCartBlock` writes for `fields`. Empty: none.
 */
export function strangeTags(html: string, fields: CartTags) {
  const refs = Object.values(fields)
    .filter(isEventKey)
    .map((key) => field(key).replace(/[.|]/g, '\\$&'))
  const ref = `(?:${refs.join('|') || '(?!)'})`
  const ours = new RegExp(
    `^(?:\\{\\{ ${ref}(?:\\|default:'[^'{}%<>"\\s\\\\]{1,300}'|\\|floatformat:2)? \\}\\}|\\{\\{ ${ref}\\|default:'[A-Za-z0-9 ]{1,40}' \\}\\}|\\{% if ${ref} %\\}|\\{% endif %\\})$`
  )
  const known = (tag: string) =>
    ours.test(tag) || klaviyoUtilityTag.test(tag) || footerTag.test(tag)
  const strange: string[] = []
  // What is left once the known tags are gone may not open another one: a
  // comment, or a tag that never closes.
  const rest = html.replace(/\{[%{][\s\S]*?[%}]\}/g, (tag) => {
    if (known(tag)) return ''
    strange.push(tag)
    return ''
  })
  const opener = /\{[{%#]/.exec(rest)
  if (opener) strange.push(rest.slice(opener.index, opener.index + 40))
  return strange
}
