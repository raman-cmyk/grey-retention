import { parse, type DefaultTreeAdapterTypes as T } from 'parse5'
import type { SectionFont } from '@/features/onboarding/brand-fonts'

/**
 * FLOW-OFFER-001: real fonts in a flow email. Claude only names a family;
 * GROS loads it. Without this every design fell back to Arial, because a
 * design may hold no style element of its own.
 */
type Face = SectionFont
const google = (
  family: string,
  path: string,
  weights: number[],
  italic = false
): Face[] =>
  weights.map((weight) => ({
    family,
    url: `https://fonts.gstatic.com/s/${path}.woff2`,
    weight,
    italic
  }))

/** Open fonts (Google Fonts, Latin) for headlines the brand has no font for. */
const headline: Face[] = [
  ...google(
    'Playfair Display',
    'playfairdisplay/v40/nuFiD-vYSZviVYUb_rj3ij__anPXDTzYgA',
    [400, 700]
  ),
  ...google(
    'Playfair Display',
    'playfairdisplay/v40/nuFkD-vYSZviVYUb_rj3ij__anPXDTnogkk7',
    [400, 700],
    true
  ),
  ...google(
    'Cormorant Garamond',
    'cormorantgaramond/v21/co3umX5slCNuHLi8bLeY9MK7whWMhyjypVO7abI26QOD_s06KnTOig',
    [500]
  ),
  ...google(
    'Cormorant Garamond',
    'cormorantgaramond/v21/co3smX5slCNuHLi8bLeY9MK7whWMhyjYrGFEsdtdc62E6zd5wDD-iNM8',
    [500],
    true
  ),
  ...google(
    'DM Serif Display',
    'dmserifdisplay/v17/-nFnOHM81r4j6k0gjAW3mujVU2B2G_Bx0g',
    [400]
  ),
  ...google(
    'DM Serif Display',
    'dmserifdisplay/v17/-nFhOHM81r4j6k0gjAW3mujVU2B2G_VB0PD2',
    [400],
    true
  ),
  ...google(
    'Instrument Serif',
    'instrumentserif/v5/jizBRFtNs2ka5fXjeivQ4LroWlx-6zUTjg',
    [400]
  ),
  ...google(
    'Instrument Serif',
    'instrumentserif/v5/jizHRFtNs2ka5fXjeivQ4LroWlx-6zAjjH7M',
    [400],
    true
  )
]
/** Common store fonts, for a brand whose own font files GROS does not have. */
const common: Face[] = [
  ...google('Poppins', 'poppins/v24/pxiEyp8kv8JHgFVrJJfecg', [400]),
  ...google('Poppins', 'poppins/v24/pxiByp8kv8JHgFVrLEj6Z1xlFQ', [600]),
  ...google('Poppins', 'poppins/v24/pxiByp8kv8JHgFVrLCz7Z1xlFQ', [700]),
  ...google(
    'Montserrat',
    'montserrat/v31/JTUSjIg1_i6t8kCHKm459Wlhyw',
    [400, 700]
  ),
  ...google(
    'Inter',
    'inter/v21/UcC73FwrK3iLTeHuS_nVMrMxCp50SjIa1ZL7',
    [400, 700]
  ),
  ...google('Lato', 'lato/v25/S6uyw4BMUTPHjx4wXg', [400]),
  ...google('Lato', 'lato/v25/S6u9w4BMUTPHh6UVSwiPGQ', [700]),
  ...google(
    'DM Sans',
    'dmsans/v17/rP2Yp2ywxg089UriI5-g4vlH9VoD8Cmcqbu0-K4',
    [400, 700]
  ),
  ...google('Jost', 'jost/v20/92zatBhPNqw73oTd4g', [400, 600])
]

const familyName = /^[A-Za-z0-9][A-Za-z0-9 _-]{0,60}$/
const fontFile = /^https:\/\/[^\s"'()<>\\{}]+$/
const face = (f: Face) =>
  `@font-face{font-family:'${f.family}';font-style:${f.italic ? 'italic' : 'normal'};font-weight:${f.weight ?? 400};src:url(${f.url})}`
const rule =
  "@font-face\\{font-family:'[A-Za-z0-9 _-]+';font-style:(?:italic|normal);font-weight:\\d{3};src:url\\(https:\\/\\/[^\\s\"'()<>\\\\{}]+\\)\\}"
const fontStyle = new RegExp(
  `<style data-gros-fonts="">(?:${rule})+</style>`,
  'g'
)
/** The most font files one email loads: each one slows it down. */
const maxFiles = 6

/** The design as Claude wrote it. Any other style element stays and is refused. */
export const withoutFlowFonts = (html: string) => html.replace(fontStyle, '')

const onlyFaces = new RegExp(`^(?:${rule})+$`)
/** The style element GROS itself adds: font files and nothing else. */
export const isFlowFontStyle = (node: T.Element) =>
  node.tagName === 'style' &&
  node.attrs.length === 1 &&
  node.attrs[0]!.name === 'data-gros-fonts' &&
  node.childNodes.length === 1 &&
  node.childNodes[0]!.nodeName === '#text' &&
  onlyFaces.test((node.childNodes[0] as T.TextNode).value)

/** Where the head really is, as a mail app reads it: "</head>" can also stand
 * inside a title or an attribute. */
function headOffset(html: string) {
  const doc = parse(html, { sourceCodeLocationInfo: true })
  const root = doc.childNodes.find(
    (node): node is T.Element => node.nodeName === 'html'
  )
  const head = root?.childNodes.find(
    (node): node is T.Element => node.nodeName === 'head'
  )
  return (
    head?.sourceCodeLocation?.endTag?.startOffset ??
    head?.sourceCodeLocation?.startTag?.endOffset ??
    root?.sourceCodeLocation?.startTag?.endOffset ??
    doc.childNodes.find((node) => node.nodeName === '#documentType')
      ?.sourceCodeLocation?.endOffset ??
    0
  )
}

/** Regular and bold first, so every family a design names gets its turn
 * before one family with many files uses them all. */
const wanted = [
  { weight: 400, italic: false },
  { weight: 700, italic: false },
  { weight: 700, italic: true },
  { weight: 400, italic: true }
]

export function withFlowFonts(html: string, brand: readonly Face[]) {
  const email = withoutFlowFonts(html)
  const css = email.replace(/&(?:quot|apos|#39|#x27);/gi, "'")
  const own = new Set(brand.map(({ family }) => family.toLowerCase()))
  const families = new Map<string, Face[]>()
  for (const f of [
    ...brand,
    ...[...headline, ...common].filter(
      ({ family }) => !own.has(family.toLowerCase())
    )
  ]) {
    const weight = f.weight ?? 400
    if (
      familyName.test(f.family) &&
      fontFile.test(f.url) &&
      weight >= 100 &&
      weight <= 900 &&
      new RegExp(
        `font(?:-family)?\\s*:[^;<>]*(?<![\\w-])${f.family}(?![\\w-]| \\w)`,
        'i'
      ).test(css)
    )
      families.set(f.family, [...(families.get(f.family) ?? []), f])
  }
  const italics = /italic|<(?:em|i)\b/i.test(css)
  const files = new Set<string>()
  const faces = new Set<Face>()
  for (const { weight, italic } of wanted) {
    if (italic && !italics) continue
    for (const all of families.values()) {
      const [best] = all
        .filter((f) => !!f.italic === italic)
        .sort(
          (a, b) =>
            Math.abs((a.weight ?? 400) - weight) -
            Math.abs((b.weight ?? 400) - weight)
        )
      if (!best || (!files.has(best.url) && files.size >= maxFiles)) continue
      files.add(best.url)
      faces.add(best)
    }
  }
  if (!faces.size) return email
  const style = `<style data-gros-fonts="">${[...faces].map(face).join('')}</style>`
  const at = headOffset(email)
  return email.slice(0, at) + style + email.slice(at)
}

/**
 * What get_job tells Claude it may name in font-family. The store's own font
 * always wins, whatever letters the design pack uses (FLOW-BRAND-001). Only a
 * store GROS knows no font of gets a serif, from GROS's own open list.
 */
export function flowFontChoices(brand: readonly Face[], font = '') {
  const names = (list: readonly string[]) => [
    ...new Set(list.map((name) => name.trim()).filter(Boolean))
  ]
  const own = names([font, ...brand.map(({ family }) => family)])
  return {
    brand: own,
    headline_serifs: own.length
      ? []
      : names(headline.map(({ family }) => family))
  }
}
