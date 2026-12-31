import { parse, type DefaultTreeAdapterTypes as T } from 'parse5'
import {
  declarations,
  maxCss,
  maxTotalCss,
  scanCss,
  siteFonts,
  split,
  type Sheet
} from './fonts'
import { words } from './logos'

/**
 * UI-BRAND-12: the colors one of the brand's own pages is made of, read
 * from its `theme-color`, its `<style>` blocks and the stylesheets passed
 * back (the Site reader fetches them, as for its fonts and tokens). Pure
 * and deterministic. Each color counts by where the page uses it: its main
 * button most, then the ones it names (`--color-primary`), its header and
 * its headings. Colors that look the same are one; plain white is left out
 * when there is anything else. They are only offered to the owner: no
 * email uses one before he picks his main color.
 */
export type ColorScores = Map<string, number>

/** Most colors kept for a site. */
export const maxSiteColors = 5
/** Most declarations read in one call, and most custom properties. */
const maxEntries = 20_000
const maxProps = 2_000
const maxValue = 500

const set = (list: string) => new Set(list.split('|'))
/** A message, a widget of someone else or another button's look: not the brand's. */
const notBrand = set(
  'error|errors|success|warning|danger|info|alert|notice|invalid|valid|disabled|sale|badge|discount|star|stars|rating|ratings|review|reviews|judgeme|jdgm|yotpo|loox|stamped|klaviyo|paypal|shopify|shop|pay|payment|facebook|instagram|twitter|tiktok|pinterest|youtube|whatsapp|social|shadow|overlay|skeleton|loading|placeholder|swatch|focus|outline|border|hover|active|selected|secondary|tertiary|ghost|link|links|close|icon|icons|plain|unstyled|toggle|captcha|cookie'
)
const buttonWords = set('button|btn|cta')
const headingWords = set('h1|h2|h3|heading|headings|title')
const barWords = set('header|announcement|footer')
/** Words of a custom property that names a color of the brand. */
const namedWords = set('brand|primary|accent|main|theme')
/** Words that say a custom property is ink on something, not the thing. */
const inkWords = set('text|label|foreground|contrast|on|ink')
const statePart =
  /::|:(?:hover|focus|focus-visible|focus-within|active|visited|disabled|checked|before|after)/i
const widthQuery = (prelude: string) =>
  /^@(?:media|container|supports)\b/i.test(prelude) &&
  /(?:width|height|orientation|aspect|prefers|print)/i.test(prelude)

type Part = 'button' | 'heading' | 'bar' | 'body'
type Entry = { parts: Part[]; name: string; value: string }
type Found = { entries: Entry[]; props: Map<string, string>; budget: number }

/** What a selector colors, or nothing we count. */
function partOf(selector: string): Part[] {
  const own = selector.replace(/:(?:not|has)\([^()]*\)/gi, '').trim()
  if (!own || statePart.test(own)) return []
  if (words(own).some((w) => notBrand.has(w))) return []
  const last = own.split(/[\s>+~]+/).pop() ?? ''
  const w = words(last)
  if (last === ':root' || /^(?:html|body)$/i.test(last)) return ['body']
  if (w.some((x) => buttonWords.has(x))) return ['button']
  if (w.some((x) => headingWords.has(x))) return ['heading']
  return w.some((x) => barWords.has(x)) ? ['bar'] : []
}

function readCss(css: string, f: Found) {
  const text = css.slice(0, Math.min(maxCss, f.budget))
  f.budget -= text.length
  const inQuery: boolean[] = []
  scanCss(
    text,
    (prelude, depth) => {
      const held = (depth > 0 && inQuery[depth - 1]) || widthQuery(prelude)
      inQuery[depth] = held
      return {
        held,
        parts:
          held || prelude.startsWith('@')
            ? []
            : [...new Set(split(prelude, ',').slice(0, 50).flatMap(partOf))]
      }
    },
    (at, body) => {
      if (at.held) return
      for (const [name, value] of declarations(body)) {
        if (f.entries.length >= maxEntries) return
        if (value.length > maxValue) continue
        if (name.startsWith('--')) {
          // The first value wins: later ones are other color schemes.
          if (f.props.size < maxProps && !f.props.has(name))
            f.props.set(name, value)
          f.entries.push({ parts: at.parts, name, value })
        } else if (
          at.parts.length &&
          /^(?:background|background-color|color)$/.test(name)
        )
          f.entries.push({ parts: at.parts, name, value })
      }
    },
    () => {}
  )
}

type Rgb = [number, number, number]
const toHex = (rgb: Rgb) =>
  `#${rgb.map((n) => Math.round(n).toString(16).padStart(2, '0')).join('')}`
const toRgb = (hex: string): Rgb => [
  parseInt(hex.slice(1, 3), 16),
  parseInt(hex.slice(3, 5), 16),
  parseInt(hex.slice(5, 7), 16)
]

/** "29, 59, 47" or "29 59 47" (how Shopify themes keep a color). */
function triplet(text: string): string | null {
  const m =
    /^(\d{1,3}(?:\.\d+)?)\s*[,\s]\s*(\d{1,3}(?:\.\d+)?)\s*[,\s]\s*(\d{1,3}(?:\.\d+)?)$/.exec(
      text.trim()
    )
  if (!m) return null
  const rgb = [Number(m[1]), Number(m[2]), Number(m[3])] as Rgb
  return rgb.every((n) => n <= 255) ? toHex(rgb) : null
}

function hsl(text: string): string | null {
  const m =
    /^(\d{1,3}(?:\.\d+)?)(?:deg)?\s*[,\s]\s*(\d{1,3}(?:\.\d+)?)%\s*[,\s]\s*(\d{1,3}(?:\.\d+)?)%$/.exec(
      text.trim()
    )
  if (!m) return null
  const [h, s, l] = [Number(m[1]), Number(m[2]) / 100, Number(m[3]) / 100]
  if (h > 360 || s > 1 || l > 1) return null
  const at = (n: number) => {
    const k = (n + h / 30) % 12
    return (
      255 *
      (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)))
    )
  }
  return toHex([at(0), at(8), at(4)])
}

/** One solid color a value sets, through `var()`; null when it sets none. */
export function solidColor(
  value: string,
  props: ReadonlyMap<string, string>,
  hops = 0
): string | null {
  const v = value.trim().toLowerCase()
  if (!v || v.length > maxValue || hops > 4) return null
  if (v === 'white') return '#ffffff'
  if (v === 'black') return '#000000'
  const hex = /^#([0-9a-f]{3,8})$/.exec(v)?.[1]
  if (hex) {
    const full = hex.length <= 4 ? [...hex].map((c) => c + c).join('') : hex
    if (full.length === 6) return `#${full}`
    // See-through colors are never the color a person sees.
    return full.length === 8 && full.endsWith('ff')
      ? `#${full.slice(0, 6)}`
      : null
  }
  const plain = triplet(v)
  if (plain) return plain
  // A `var()` keeps its name's own capitals.
  const ref = /^var\(\s*(--[\w-]{1,100})\s*(?:,([^]*))?\)$/i.exec(value.trim())
  if (ref)
    return solidColor(props.get(ref[1]!) ?? ref[2] ?? '', props, hops + 1)
  const fn = /^(rgb|hsl)a?\(([^]*)\)$/i.exec(value.trim())
  if (fn) {
    const inner = split(fn[2]!, ',')
    // `rgba(var(--color-button), var(--alpha))`: the first is the color.
    if (/^\s*var\(/i.test(fn[2]!)) {
      const [first, alpha] = fn[2]!.includes('/')
        ? fn[2]!.split('/')
        : [inner[0]!, inner[1]]
      return alpha !== undefined && opacity(alpha, props) < 1
        ? null
        : solidColor(first!, props, hops + 1)
    }
    const [head, slash] = fn[2]!.split('/')
    const list = split(head!, ',')
    const alpha = slash ?? list[3]
    if (alpha !== undefined && opacity(alpha, props) < 1) return null
    const three = list.length >= 3 ? list.slice(0, 3).join(',') : head!
    return fn[1]!.toLowerCase() === 'rgb' ? triplet(three) : hsl(three)
  }
  return null
}

/** How solid; a value that cannot be read counts as solid. */
function opacity(value: string, props: ReadonlyMap<string, string>): number {
  const v = value.trim()
  const ref = /^var\(\s*(--[\w-]{1,100})/.exec(v)
  const n = parseFloat(ref ? (props.get(ref[1]!) ?? '1') : v)
  if (!Number.isFinite(n)) return 1
  return /%$/.test(v) ? n / 100 : n
}

/** The color of a `background` shorthand: its first part that is one. */
function backgroundColor(value: string, props: ReadonlyMap<string, string>) {
  if (/\b(?:gradient|url)\s*\(/i.test(value)) return null
  const whole = solidColor(value, props)
  if (whole) return whole
  for (const part of split(value.replace(/\s+/g, ' ').trim(), ' ')) {
    // A bare number is a position or a size, never a color here.
    const c = /^[\d.]/.test(part) ? null : solidColor(part, props)
    if (c) return c
  }
  return null
}

/** How much a custom property's name says about the brand's look. */
function nameScore(name: string) {
  const w = words(name)
  if (w.some((x) => notBrand.has(x))) return 0
  const ink = w.some((x) => inkWords.has(x))
  if (w.some((x) => buttonWords.has(x))) return ink ? 0 : 8
  if (w.some((x) => namedWords.has(x))) return ink ? 0 : 5
  if (w.some((x) => headingWords.has(x))) return 2
  return w.includes('background') || w.includes('bg') ? 1 : 0
}

type Node = T.ChildNode | T.ParentNode
const isElement = (n: Node): n is T.Element => 'tagName' in n
const children = (n: Node): T.ChildNode[] =>
  'childNodes' in n ? n.childNodes : []
const textOf = (n: T.Element) =>
  children(n)
    .map((t) => ('value' in t ? t.value : ''))
    .join('')

/** One page's colors and how much each counts. Never fails. */
export function siteColors(
  html: string,
  { sheets = [] }: { sheets?: readonly Sheet[] } = {}
): ColorScores {
  const scores: ColorScores = new Map()
  try {
    const f: Found = { entries: [], props: new Map(), budget: maxTotalCss }
    const themes: string[] = []
    const stack = [...children(parse(html.slice(0, 2_000_000)))].reverse()
    while (stack.length) {
      const c = stack.pop()!
      if (!isElement(c)) continue
      if (c.tagName === 'style') readCss(textOf(c), f)
      if (c.tagName === 'meta') {
        const at = (name: string) =>
          c.attrs.find((a) => a.name === name)?.value ?? ''
        if (at('name').toLowerCase() === 'theme-color')
          themes.push(at('content'))
      }
      const kids = children(c)
      for (let i = kids.length - 1; i >= 0; i--) stack.push(kids[i]!)
    }
    for (const sheet of sheets) readCss(sheet.css, f)
    // The same color said ten times in one place is still one place.
    const seen = new Set<string>()
    const add = (hex: string | null, score: number, place: string) => {
      if (!hex || !score || seen.has(`${place} ${hex}`)) return
      seen.add(`${place} ${hex}`)
      scores.set(hex, (scores.get(hex) ?? 0) + score)
    }
    for (const theme of themes) add(solidColor(theme, f.props), 4, 'theme')
    for (const e of f.entries) {
      if (e.name.startsWith('--')) {
        const score = nameScore(e.name)
        if (score) add(solidColor(e.value, f.props), score, `name ${score}`)
        continue
      }
      const ink = e.name === 'color'
      const color = ink
        ? solidColor(e.value, f.props)
        : backgroundColor(e.value, f.props)
      for (const part of e.parts)
        add(
          color,
          part === 'button'
            ? ink
              ? 0
              : 10
            : part === 'heading'
              ? ink
                ? 3
                : 0
              : part === 'bar'
                ? ink
                  ? 0
                  : 3
                : 2,
          `${part} ${ink}`
        )
    }
  } catch {
    // A page this cannot read gives the colors found so far.
  }
  return scores
}

const apart = (a: string, b: string) => {
  const [x, y] = [toRgb(a), toRgb(b)]
  return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2])
}
/** How far from gray a color is: 0 to 255. */
const vivid = (hex: string) => {
  const rgb = toRgb(hex)
  return Math.max(...rgb) - Math.min(...rgb)
}
const white = (hex: string) => Math.min(...toRgb(hex)) >= 250

/**
 * The site's colors from its pages': the ones it uses most first, at most
 * `maxSiteColors`, each clearly different from the others. A gray, black
 * or white counts for less than a real color used in the same places.
 */
export function mergeSiteColors(
  pages: readonly (ColorScores | null | undefined)[]
): string[] {
  const total: ColorScores = new Map()
  for (const page of pages)
    for (const [hex, score] of page ?? [])
      total.set(hex, (total.get(hex) ?? 0) + score)
  const ranked = [...total]
    .map(([hex, score]) => ({
      hex,
      score: vivid(hex) < 16 ? score / 3 : score
    }))
    .sort((a, b) => b.score - a.score || a.hex.localeCompare(b.hex))
    .map((c) => c.hex)
  const kept: string[] = []
  for (const hex of ranked)
    if (!white(hex) && kept.every((k) => apart(k, hex) >= 32)) kept.push(hex)
  return kept.slice(0, maxSiteColors)
}

/**
 * One page's colors with its theme's stylesheets, exactly as `pageTokens`
 * reads its tokens (the shared `sheet` reader fetches each once). Null when
 * it links stylesheets but none could be read, or the time is up.
 */
export async function pageColors(
  page: { html: string; url: string },
  sheet?: (url: string) => Promise<Sheet | null>,
  late: () => boolean = () => false
): Promise<ColorScores | null> {
  try {
    if (!sheet) return siteColors(page.html)
    const linked = siteFonts(page.html, page.url).stylesheets.filter(
      (s) => s.from === 'site'
    )
    if (!linked.length) return siteColors(page.html)
    const sheets = (await Promise.all(linked.map((s) => sheet(s.url)))).filter(
      (s) => s !== null
    )
    if (!sheets.length || late()) return null
    return siteColors(page.html, { sheets })
  } catch {
    return null
  }
}
