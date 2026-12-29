import { parse, type DefaultTreeAdapterTypes as T } from 'parse5'
import { safeColor, type BlockBrand } from '@/features/blocks/brand'
import type { DesignIssue } from './contracts'

/**
 * FLOW-BRAND-001: a design pack can come from any brand. It only sets the
 * standard of the design. This check makes sure the finished email is in the
 * store's own colours and font, whatever the pack looks like.
 */
type Rgb = [number, number, number]
const rgbOf = (hex: string): Rgb => [
  parseInt(hex.slice(1, 3), 16),
  parseInt(hex.slice(3, 5), 16),
  parseInt(hex.slice(5, 7), 16)
]
const spread = (color: Rgb) => Math.max(...color) - Math.min(...color)

/** Every colour of the store: the four GROS gave a job first, then the
 * others GROS found on its site. */
export const brandColours = (brand: BlockBrand, others: readonly string[]) => [
  ...new Set(
    [brand.accent, brand.dark, brand.ink, brand.background, ...others]
      .map((value) => safeColor(value, ''))
      .filter(Boolean)
  )
]

/** What get_job says about the store's own look (FLOW-BRAND-001). */
export const flowBrandLook = (
  brand: BlockBrand,
  others: readonly string[] = []
) => ({
  main_color: brand.accent,
  dark_color: brand.dark,
  text_color: brand.ink,
  page_color: brand.background,
  other_colors: brandColours(brand, others).filter(
    (c) => !brandColours(brand, []).includes(c)
  ),
  also_allowed:
    'Lighter and darker shades of these, white, black and neutral greys. GROS refuses every other colour.'
})

/** How far a colour is from the lighter and darker shades of another. */
function fromShades(color: Rgb, base: Rgb) {
  const to = (end: number) => {
    const line = base.map((c) => end - c)
    const length = line.reduce((sum, d) => sum + d * d, 0)
    const at = length
      ? Math.min(
          1,
          Math.max(
            0,
            color.reduce((sum, c, i) => sum + (c - base[i]!) * line[i]!, 0) /
              length
          )
        )
      : 0
    return Math.hypot(...color.map((c, i) => c - base[i]! - at * line[i]!))
  }
  return Math.min(to(0), to(255))
}
/** What is left of a colour without its lightness: which way it leans. */
const lean = (color: Rgb) => {
  const mean = (color[0] + color[1] + color[2]) / 3
  return color.map((c) => c - mean)
}
/** Near white or black every colour is close to every other, so a pale cream
 * is only a shade of blue when it leans the same way. */
function sameHue(a: Rgb, b: Rgb) {
  const [x, y] = [lean(a), lean(b)]
  const size = Math.hypot(...x) * Math.hypot(...y)
  return size > 0 && x.reduce((sum, d, i) => sum + d * y[i]!, 0) / size > 0.85
}
/** Room for rounding, too little to see. */
const near = 14
const neutral = 5
const isStores = (color: Rgb, bases: readonly Rgb[]) =>
  spread(color) <= neutral ||
  bases.some(
    (base) =>
      Math.hypot(...color.map((c, i) => c - base[i]!)) <= 3 ||
      (sameHue(color, base) && fromShades(color, base) <= near)
  )

const cssNames =
  /\b(?:aqua(?:marine)?|azure|beige|bisque|blanchedalmond|blue(?:violet)?|brown|burlywood|cadetblue|chartreuse|chocolate|coral|cornflowerblue|cornsilk|crimson|cyan|dark(?:blue|cyan|goldenrod|green|khaki|magenta|olivegreen|orange|orchid|red|salmon|seagreen|slateblue|turquoise|violet)|deep(?:pink|skyblue)|dodgerblue|firebrick|floralwhite|forestgreen|fuchsia|gold(?:enrod)?|green(?:yellow)?|honeydew|hotpink|indianred|indigo|ivory|khaki|lavender(?:blush)?|lawngreen|lemonchiffon|light(?:blue|coral|cyan|goldenrodyellow|green|pink|salmon|seagreen|skyblue|steelblue|yellow)|lime(?:green)?|linen|magenta|maroon|medium(?:aquamarine|blue|orchid|purple|seagreen|slateblue|springgreen|turquoise|violetred)|midnightblue|mintcream|mistyrose|moccasin|navajowhite|navy|oldlace|olive(?:drab)?|orange(?:red)?|orchid|pale(?:goldenrod|green|turquoise|violetred)|papayawhip|peachpuff|peru|pink|plum|powderblue|purple|rebeccapurple|red|rosybrown|royalblue|saddlebrown|salmon|sandybrown|sea(?:green|shell)|sienna|skyblue|slateblue|springgreen|steelblue|tan|teal|thistle|tomato|turquoise|violet|wheat|yellow(?:green)?)\b/i
const paints = /color$|^background(?:-image)?$|^border|^box-shadow$/

/** Every colour in one CSS value: hex, or as written when GROS cannot read it. */
function coloursIn(value: string) {
  const plain = value.replace(/url\([^)]*\)/gi, '')
  const hex = [...plain.matchAll(/#[\da-f]{3,8}\b/gi)].map(([found]) =>
    found.length === 5 || found.length === 9
      ? found.slice(0, found.length === 5 ? 4 : 7)
      : found
  )
  const rgb = [
    ...plain.matchAll(
      /rgba?\(\s*(\d{1,3})\s*[, ]\s*(\d{1,3})\s*[, ]\s*(\d{1,3})\s*(?:[,/][^)]*)?\)/gi
    )
  ].map(
    ([, ...parts]) =>
      `#${parts
        .slice(0, 3)
        .map((part) =>
          Math.min(255, Number(part)).toString(16).padStart(2, '0')
        )
        .join('')}`
  )
  const rest = plain.replace(/#[\da-f]{3,8}\b|rgba?\([\d\s.,/%]*\)/gi, '')
  const other =
    rest.match(
      /(?:rgb|hsl|hwb|lab|lch|oklab|oklch|color|color-mix)a?\([^)]*\)/i
    )?.[0] ?? rest.match(cssNames)?.[0]
  return [...hex, ...rgb, ...(other ? [other] : [])]
}

const generic = new Set(
  'arial,helvetica,helvetica neue,georgia,times,times new roman,verdana,tahoma,trebuchet ms,courier new,sans-serif,serif,monospace'.split(
    ','
  )
)
const families = (value: string) =>
  value
    .split(',')
    .map((name) =>
      name
        .replace(/["']|!important/g, '')
        .trim()
        .toLowerCase()
    )
    .filter(Boolean)

/** The owner may ask for another colour or font: then theirs is the choice.
 * No words that are products or plain layout too, such as coral or white. */
const colourWords =
  /#[\da-f]{3,8}\b|\b(?:colou?r(?:s|ed|ful)?|palette|warmer|cooler|(?:light |dark |pale )?(?:red|blue|green|yellow|orange|purple|pink|brown|teal|navy|turquoise|beige|cream|gold(?:en)?|burgundy|bordeaux|maroon|terracotta|lilac|mauve|mustard|magenta|violet|crimson))\b/i
export const asksForColour = (words: readonly string[]) =>
  words.some((said) => colourWords.test(said))
const ownFont =
  /\b(?:our|my|own|brand(?:[’']?s)?|store(?:[’']?s)?|(?:web)?site(?:[’']?s)?)\s+(?:own\s+|brand\s+)?(?:fonts?|typefaces?|lettering)\b/gi
/** Not when they ask for the store's own font: that is what GROS wants too. */
export const asksForFont = (words: readonly string[], named: string[] = []) =>
  words.some(
    (said) =>
      /\b(?:fonts?|typefaces?|lettering|serif)\b/i.test(
        said.replace(ownFont, '')
      ) || named.some((family) => said.toLowerCase().includes(family))
  )

const storeFonts = (font: string, others: readonly string[]) => [
  ...new Set([font, ...others].map((f) => f.trim()).filter(Boolean))
]

/**
 * FLOW-NOTES-001: a font of the design pack is not worth holding an email for,
 * because GROS can repair it. Puts the store's font first in every
 * `font-family` that `checkFlowBrand` would refuse and takes unknown fonts
 * out. Only style attributes change, each by itself, so a section stays the
 * same text as its part of the email.
 */
export function storeFontFixer(
  html: string,
  context: {
    font: string
    fonts: readonly string[]
    pack: boolean
    asked: readonly string[]
  }
): (html: string) => string {
  const own = storeFonts(context.font, context.fonts)
  if (!own.length) return (same) => same
  const known = new Set(own.map((f) => f.toLowerCase()))
  const seen = new Set<string>()
  const rewrite = (part: string) =>
    part.replace(
      /(\sstyle\s*=\s*)(?:"([^"]*)"|'([^']*)')/gi,
      (all, start: string, double?: string, single?: string) => {
        const css = (double ?? single ?? '')
          .replace(/&(?:quot|#0*34|#x0*22);/gi, '"')
          .replace(/&(?:apos|#0*39|#x0*27);/gi, "'")
        // The end of another entity would read as the end of a rule.
        if (/&#?\w+;/.test(css)) return all
        const fixed = css.replace(
          /((?:^|;)\s*font-family\s*:)([^;]*)/gi,
          (rule, name: string, value: string) => {
            const named = families(value)
            const wrong = named.filter(
              (family, i) =>
                !known.has(family) &&
                (!generic.has(family) || (context.pack && i === 0))
            )
            if (!wrong.length) return rule
            for (const family of wrong) seen.add(family)
            const rest = named.filter(
              (family) => known.has(family) || generic.has(family)
            )
            const list = known.has(rest[0] ?? '')
              ? rest
              : [
                  own[0]!.toLowerCase(),
                  ...rest.filter((f) => f !== own[0]!.toLowerCase())
                ]
            if (!list.some((f) => generic.has(f))) list.push('sans-serif')
            const written = list.map((family) => {
              const name = own.find((f) => f.toLowerCase() === family) ?? family
              return /^[a-z-]+$/.test(name)
                ? name
                : `'${name.replace(/['"\\<>;]/g, '')}'`
            })
            return `${name}${written.join(',')}${/!important/i.test(value) ? ' !important' : ''}`
          }
        )
        return fixed === css
          ? all
          : `${start}"${fixed.replace(/"/g, '&quot;')}"`
      }
    )
  rewrite(html)
  return !seen.size || asksForFont(context.asked, [...seen])
    ? (same) => same
    : rewrite
}

export function checkFlowBrand(
  /** The email without the GROS footer, which is the owner's already. */
  html: string,
  context: {
    brand: BlockBrand
    /** The store's other colours, beside the four in `brand`. */
    colours?: readonly string[]
    /** The families the store itself uses. */
    fonts: readonly string[]
    /** Serifs GROS offers when it knows no font of the store. */
    openFonts: readonly string[]
    /** The design pack is a set of real emails, not a simple GROS style. */
    pack: boolean
    /** What the owner asked to change in this email. */
    asked?: readonly string[]
  }
): DesignIssue[] {
  const own = brandColours(context.brand, context.colours ?? [])
  const bases = own.map(rgbOf)
  const wrong = new Set<string>()
  const used = new Set<string>()
  const strange = new Set<string>()
  const unbranded = new Set<string>()
  const brandFonts = storeFonts(context.brand.font, context.fonts)
  const first = new Set(
    (brandFonts.length ? brandFonts : context.openFonts).map((f) =>
      f.toLowerCase()
    )
  )
  const paint = (value: string) => {
    for (const found of coloursIn(value)) {
      const hex = safeColor(found, '')
      if (!hex) {
        wrong.add(found)
        continue
      }
      used.add(hex)
      if (!isStores(rgbOf(hex), bases)) wrong.add(hex)
    }
  }
  const stack: T.ChildNode[] = [...parse(html).childNodes]
  while (stack.length) {
    const node = stack.pop()!
    if (!('tagName' in node)) continue
    for (const { name, value } of node.attrs) {
      if (name === 'bgcolor') paint(value)
      if (name !== 'style') continue
      for (const part of value.split(';')) {
        const at = part.indexOf(':')
        const key = part.slice(0, at).trim().toLowerCase()
        const css = part.slice(at + 1).trim()
        if (paints.test(key)) paint(css)
        if (key !== 'font-family') continue
        const named = families(css)
        for (const family of named)
          if (!first.has(family) && !generic.has(family)) strange.add(family)
        // A simple style may ask for Georgia in its headline.
        if (
          context.pack &&
          brandFonts.length &&
          named[0] &&
          !first.has(named[0])
        )
          unbranded.add(named[0])
      }
    }
    stack.push(...node.childNodes)
  }
  const issues: DesignIssue[] = []
  const asked = context.asked ?? []
  if (!asksForColour(asked)) {
    if (wrong.size)
      issues.push({
        check: 'brand',
        message:
          'Some colours are not the store’s. Take the layout from the design pack and every colour from the store: its own colours, lighter or darker shades of them, white, black or a neutral grey.',
        found: [...wrong].slice(0, 8).join(', '),
        allowed: own.slice(0, 12).join(', ')
      })
    const accent = safeColor(context.brand.accent, '')
    if (accent && !used.has(accent))
      issues.push({
        check: 'brand',
        message:
          'The store’s main colour is nowhere in this email. Use it where the reader looks first, such as the main button or a coloured panel.',
        allowed: accent
      })
  }
  const letters = [...new Set([...strange, ...unbranded])]
  if (!asksForFont(asked, letters) && (strange.size || unbranded.size))
    issues.push({
      check: 'brand',
      message: brandFonts.length
        ? 'Use the store’s own font first in every font-family, headlines too. Take only the size, weight and spacing of the letters from the design pack.'
        : 'Use only a font listed in flow_step.fonts, or a standard email font.',
      found: letters.slice(0, 6).join(', '),
      allowed: (brandFonts.length ? brandFonts : context.openFonts).join(', ')
    })
  return issues
}
