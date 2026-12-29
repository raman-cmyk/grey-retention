import { parse, type DefaultTreeAdapterTypes as T } from 'parse5'
import { fontStack } from '@/features/blocks/brand'
import {
  closestCreative,
  creativeFonts,
  creativeStack,
  type CreativeFont
} from './creative-fonts'

/**
 * FLOW-FONTS-001: which font stands where. Reading text and buttons are always
 * in the store's font, so every email stays recognizably the store's.
 * Headlines and small accents may use up to two creative fonts, the same ones
 * through a whole flow. GROS repairs a design that does otherwise and never
 * holds an email for a font.
 */
export const mostCreative = 2
/** Letters this large are a headline, whatever they say. */
const large = 22
/** A small line up to this long is an accent; a longer one is reading text. */
const accent = 60

const generic = new Set(
  'arial,helvetica,helvetica neue,georgia,times,times new roman,verdana,tahoma,trebuchet ms,courier new,sans-serif,serif,monospace'.split(
    ','
  )
)
const names = (value: string) =>
  value
    .split(',')
    .map((name) => name.replace(/["']|!important/g, '').trim())
    .filter(Boolean)

const familyRule =
  /(^|;)\s*font-family\s*:((?:"[^"]*"|'[^']*'|[^;"'])*)(?=;|$)/gi
const ownFont =
  /\b(?:our|my|own|brand(?:[’']?s)?|store(?:[’']?s)?|(?:web)?site(?:[’']?s)?)\s+(?:own\s+|brand\s+)?(?:fonts?|typefaces?|lettering)\b/gi
/** Not when they ask for the store's own font: that is what GROS wants too. */
export const asksForFont = (words: readonly string[], named: string[] = []) =>
  words.some(
    (said) =>
      /\b(?:fonts?|typefaces?|lettering|serif)\b/i.test(
        said.replace(ownFont, '')
      ) ||
      named.some((family) =>
        ` ${said.toLowerCase().replace(/[^a-z0-9]+/g, ' ')} `.includes(
          ` ${family.toLowerCase().replace(/[^a-z0-9]+/g, ' ')} `
        )
      )
  )

const styleOf = (el: T.Element) =>
  el.attrs.find((a) => a.name === 'style')?.value ?? ''
/** The family a style sets, as written; undefined when it sets none or
 * takes over the one around it. */
function familyOf(css: string) {
  const long = [...css.matchAll(familyRule)].at(-1)
  const short = [...css.matchAll(/(?:^|;)\s*font\s*:([^;]*)/gi)].at(-1)
  const value =
    long && (!short || long.index > short.index)
      ? long[2]
      : short?.[1]?.match(/\d[\w.%]*(?:\s*\/\s*[\w.%]+)?\s+(.+)$/)?.[1]
  const first = names(value ?? '')[0]
  return first &&
    !/^(?:inherit|initial|unset|revert|revert-layer)$/i.test(first)
    ? value!.trim()
    : undefined
}
function sizeOf(css: string, inherited: number) {
  const found = [
    ...css.matchAll(
      /(?:^|;)\s*font(?:-size)?\s*:[^;]*?(\d+(?:\.\d+)?)(px|pt|r?em|%)/gi
    )
  ].at(-1)
  if (!found) return inherited
  const n = Number(found[1])
  switch (found[2]!.toLowerCase()) {
    case 'pt':
      return (n * 4) / 3
    case 'rem':
      return n * 16
    case 'em':
      return n * inherited
    case '%':
      return (n / 100) * inherited
    default:
      return n
  }
}
const headingSize: Record<string, number> = { h1: 32, h2: 24, h3: 19 }
const blocks = new Set(
  'html body table tbody thead tfoot tr td th div p h1 h2 h3 h4 h5 h6 ul ol li center'.split(
    ' '
  )
)
/** The words that stand directly in a block, without those of blocks in it. */
function wordsIn(block: T.ParentNode): string {
  return block.childNodes
    .map((node) =>
      node.nodeName === '#text'
        ? (node as T.TextNode).value
        : 'tagName' in node && !blocks.has(node.tagName)
          ? wordsIn(node)
          : ''
    )
    .join('')
}

type Rule = {
  /** The store's font; '' when GROS knows none. */
  font: string
  /** The other families of the store. */
  fonts: readonly string[]
  /** Creative fonts the other emails of this flow already use. */
  kept?: readonly string[]
  /** A simple GROS style may ask for Georgia. */
  system?: boolean
  /** What the owner asked to change: a font they name is their choice. */
  asked?: readonly string[]
}
type Seen = {
  el: T.Element
  /** The family this element sets itself. */
  own?: string
  size: number
}

/** The creative fonts an email uses, the largest letters first. */
export function creativeIn(html: string, store: readonly string[] = []) {
  const own = new Set(store.map((f) => f.toLowerCase()))
  const sizes = new Map<string, number>()
  for (const { own: family, size } of walk(html).elements) {
    const first = names(family ?? '')[0]
    const font =
      first && !own.has(first.toLowerCase())
        ? creativeFonts.find(
            (f) => f.family.toLowerCase() === first.toLowerCase()
          )
        : undefined
    if (font)
      sizes.set(font.family, Math.max(size, sizes.get(font.family) ?? 0))
  }
  return [...sizes].sort(([, a], [, b]) => b - a).map(([family]) => family)
}

function walk(html: string) {
  const elements: Seen[] = []
  const texts: {
    parent: T.Element
    /** The element whose family these words are in. */
    from?: T.Element
    size: number
    link: boolean
    block: T.ParentNode
  }[] = []
  const visit = (
    parent: T.ParentNode,
    from: T.Element | undefined,
    size: number,
    link: boolean,
    block: T.ParentNode
  ) => {
    for (const node of parent.childNodes) {
      if (node.nodeName === '#text') {
        if ('tagName' in parent && (node as T.TextNode).value.trim())
          texts.push({ parent, from, size, link, block })
        continue
      }
      if (
        !('tagName' in node) ||
        ['style', 'script', 'title'].includes(node.tagName)
      )
        continue
      const css = styleOf(node)
      const own = familyOf(css)
      const letters = sizeOf(css, headingSize[node.tagName] ?? size)
      elements.push({ el: node, own, size: letters })
      visit(
        node,
        own ? node : from,
        letters,
        link || node.tagName === 'a',
        blocks.has(node.tagName) ? node : block
      )
    }
  }
  const doc = parse(html, { sourceCodeLocationInfo: true })
  visit(doc, undefined, 16, false, doc)
  return { elements, texts }
}

export function settleFonts(html: string, rule: Rule) {
  const store = [
    ...new Set([rule.font, ...rule.fonts].map((f) => f.trim()).filter(Boolean))
  ]
  const isStore = (name: string) =>
    store.some((f) => f.toLowerCase() === name.toLowerCase())
  const storeStack = fontStack(store[0])
  const { elements, texts } = walk(html)
  const same = {
    fix: (part: string) => part,
    creative: creativeIn(html, store).slice(0, mostCreative),
    changed: [] as string[]
  }
  const strange = elements.flatMap(({ own }) => {
    const first = names(own ?? '')[0]
    return first && !isStore(first) ? [first] : []
  })
  if (asksForFont(rule.asked ?? [], strange)) return same

  const chosen = (rule.kept ?? [])
    .flatMap((name) => closestCreative(name) ?? [])
    .slice(0, mostCreative)
  const changed = new Set<string>()
  /** The creative font a name stands for here; null: the store's own. */
  const creative = new Map<string, CreativeFont | null>()
  // The largest letters choose first, wherever they stand.
  for (const { own } of [...elements].sort((a, b) => b.size - a.size)) {
    const first = names(own ?? '')[0]
    if (!first || isStore(first) || generic.has(first.toLowerCase())) continue
    if (creative.has(first.toLowerCase())) continue
    const font = closestCreative(first)
    // A full list keeps what it has: the same kind of letter first.
    let use: CreativeFont | null = null
    if (font)
      if (chosen.includes(font)) use = font
      else if (chosen.length < mostCreative) {
        chosen.push(font)
        use = font
      } else use = chosen.find(({ kind }) => kind === font.kind) ?? null
    creative.set(first.toLowerCase(), use)
    if (use?.family.toLowerCase() !== first.toLowerCase())
      changed.add(`${first} became ${use?.family ?? (store[0] || 'Arial')}`)
  }

  /** What each element that names a family should name. */
  const target = new Map<T.Element, string>()
  const inCreative = new Set<T.Element>()
  for (const { el, own } of elements) {
    if (!own) continue
    const list = names(own)
    const first = list[0]!
    const use = creative.get(first.toLowerCase())
    if (use) {
      target.set(el, creativeStack(use))
      inCreative.add(el)
    } else if (generic.has(first.toLowerCase()) && !isStore(first)) {
      const known = list.filter(
        (f) => isStore(f) || generic.has(f.toLowerCase())
      )
      if (store.length && !rule.system) target.set(el, storeStack)
      else if (known.length < list.length) target.set(el, known.join(','))
    } else if (
      !isStore(first) ||
      list.some((f) => !isStore(f) && !generic.has(f.toLowerCase()))
    )
      target.set(el, fontStack(isStore(first) ? first : store[0]))
  }
  const switched = new Set<T.Element>()
  for (const { parent, from, size, link, block } of texts) {
    if (!from || !inCreative.has(from) || size >= large) continue
    if (!link && wordsIn(block).replace(/\s+/g, ' ').trim().length <= accent)
      continue
    switched.add(parent)
    changed.add('Reading text and buttons are in the store’s font')
  }
  // A headline inside such a text keeps the letters it had.
  for (const { parent, from } of texts) {
    if (!from || !inCreative.has(from) || switched.has(parent)) continue
    for (let at: T.ParentNode | null = parent; at && 'tagName' in at;) {
      if (switched.has(at)) {
        target.set(parent, target.get(from)!)
        break
      }
      if (at === from) break
      at = at.parentNode
    }
  }
  for (const el of switched) target.set(el, storeStack)

  const edits = new Map<number, { end: number; text: string }>()
  for (const [el, stack] of target) {
    const css = styleOf(el)
    if (
      names(familyOf(css) ?? '')
        .join()
        .toLowerCase() === names(stack).join().toLowerCase()
    )
      continue
    const place = el.sourceCodeLocation
    const at = place?.attrs?.style
    const important = [...css.matchAll(familyRule)].some(([all]) =>
      /!important/i.test(all)
    )
    const rest = css.replace(familyRule, '').replace(/^[\s;]+|[\s;]+$/g, '')
    const value = `${rest ? `${rest};` : ''}font-family:${stack}${important ? ' !important' : ''}`
    const text = `style="${value.replace(/&/g, '&amp;').replace(/"/g, '&quot;')}"`
    if (at) edits.set(at.startOffset, { end: at.endOffset, text })
    else if (place) {
      const after =
        (place.startTag ?? place).startOffset + 1 + el.tagName.length
      edits.set(after, { end: after, text: ` ${text}` })
    }
  }
  const all = [...edits].sort(([a], [b]) => b - a)
  /** The whole email, or one section of it: the same edits in both. */
  const fix = (part: string) => {
    const from = part === html ? 0 : html.indexOf(part)
    if (from < 0) return part
    let fixed = part
    for (const [start, { end, text }] of all)
      if (start >= from && end <= from + part.length)
        fixed = fixed.slice(0, start - from) + text + fixed.slice(end - from)
    return fixed
  }
  return {
    fix,
    creative: creativeIn(fix(html), store),
    changed: [...changed]
  }
}

/** Where a list starts for this design: another one starts elsewhere, so that
 * the first names on the list are not in every email. */
const turned = <X>(list: readonly X[], seed: string) => {
  let sum = 0
  for (const letter of seed) sum = (sum * 31 + letter.charCodeAt(0)) % 99991
  const at = list.length ? sum % list.length : 0
  return [...list.slice(at), ...list.slice(0, at)]
}

/**
 * What get_job tells Claude about fonts: the whole list by feel. The fonts the
 * flow already uses come in `already_in_this_flow`.
 */
export function fontBrief(
  store: readonly string[],
  kept: readonly string[] | null,
  seed = ''
) {
  const own = new Set(store.map((f) => f.toLowerCase()))
  const moods = Map.groupBy(
    creativeFonts.filter(({ family }) => !own.has(family.toLowerCase())),
    ({ mood }) => mood
  )
  return {
    brand: store,
    creative: turned([...moods], seed).map(([feel, fonts]) => ({
      feel,
      fonts: turned(fonts, seed).map(({ family, feel: letters, files }) => {
        const weights = [...new Set(files.map(([weight]) => weight))]
        const italic = files.some(([, slanted]) => slanted)
        return `${family} (${weights.join(', ')}${italic ? ', italic' : ''}): ${letters}`
      })
    })),
    most_creative_fonts: mostCreative,
    ...(kept ? { already_in_this_flow: kept.slice(0, mostCreative) } : {}),
    rule: 'Reading text and buttons: the brand font. Headlines and small accents: up to two creative fonts from this list. First find the feel of the design, then the font nearest to its letters. The order of the list means nothing. Name only the family in font-family: GROS loads it and adds the backup for Gmail and Outlook, which load no fonts.'
  }
}
