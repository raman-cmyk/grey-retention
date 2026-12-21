import { parse, serialize, type DefaultTreeAdapterTypes as T } from 'parse5'
import {
  parseBlock,
  type Block,
  type BlockType
} from '@/features/email/blocks/catalog'
import type { BlockBrand } from '@/features/email/blocks/brand'
import { safeColor } from '@/features/email/blocks/brand'
import { BlockRenderError, renderBlock } from '@/features/email/blocks/render'
import {
  replicaAttrs,
  replicaColourCheck,
  replicaCssProperty,
  replicaPalette
} from '../compile'

/**
 * DES-V2-001 (owner request, 15 Dec 2026): "If a section block is built
 * already and is very similar to what we are trying to build, there is no
 * point writing the code from scratch." A reference section that matches
 * one of GROS's 20 tested blocks is drawn by that block's own renderer and
 * then adapted to the reference designer's stricter email rules, so it
 * passes exactly the same checks as hand-written sections:
 *
 * - the blocks' phone class `gr-col` becomes the designer's `replica-column`
 *   (both stack the columns on a phone); other block classes are dropped;
 * - attributes and CSS the designer does not allow are dropped;
 * - every font stack becomes the brand font with an allowed fallback;
 * - text under 14px is raised to 14px;
 * - a colour outside the palette becomes the nearest palette colour, or a
 *   neutral grey of the same lightness.
 *
 * The footer block is never used: the compiler adds the required footer.
 */
export { designerBlockTypes } from './plan-schema'

const hex = (v: string) => safeColor(v, '#000000')
const rgb = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16))

/** The nearest allowed colour for a colour outside the palette. */
export function nearestAllowedColour(
  value: string,
  brand: Pick<BlockBrand, 'ink' | 'background' | 'accent' | 'dark'>
) {
  const ok = replicaColourCheck(brand as never)
  const c = hex(value)
  if (ok(c)) return c
  const [r, g, b] = rgb(c) as [number, number, number]
  let best = '',
    bestDistance = Infinity
  for (const p of replicaPalette(brand as never)) {
    const [pr, pg, pb] = rgb(p) as [number, number, number]
    const d = Math.hypot(r - pr, g - pg, b - pb)
    if (d < bestDistance) {
      best = p
      bestDistance = d
    }
  }
  if (bestDistance <= 60) return best
  const grey = Math.round(0.299 * r + 0.587 * g + 0.114 * b)
  const two = grey.toString(16).padStart(2, '0')
  return `#${two}${two}${two}`
}

function fontStack(value: string, brandFont: string) {
  const serif = /\bserif\b/i.test(value) && !/sans-serif/i.test(value)
  return `'${brandFont}', ${serif ? "Georgia, 'Times New Roman', serif" : 'Arial, Helvetica, sans-serif'}`
}

function cleanStyle(style: string, brand: BlockBrand) {
  const out: string[] = []
  for (const declaration of style.split(';')) {
    const split = declaration.indexOf(':')
    if (split < 1) continue
    let key = declaration.slice(0, split).trim().toLowerCase()
    let value = declaration.slice(split + 1).trim()
    if (!value) continue
    if (
      /url\s*\(|@|\\|[<>]|expression|var\s*\(|(?:rgba?|hsla?)\s*\(/i.test(value)
    )
      continue
    if (key === 'background') {
      if (!/^#[\da-f]{3}(?:[\da-f]{3})?$/i.test(value)) continue
      key = 'background-color'
    }
    if (!replicaCssProperty.test(key)) continue
    if (key === 'font-family') value = fontStack(value, brand.font)
    if (key === 'font-size') {
      const px = /^(\d+(?:\.\d+)?)px$/.exec(value)
      if (!px) continue
      if (Number(px[1]) < 14) value = '14px'
    }
    if (/color$/.test(key) && value !== 'transparent') {
      if (!/^#[\da-f]{3}(?:[\da-f]{3})?$/i.test(value)) continue
    }
    value = value.replace(/#[\da-f]{6}\b|#[\da-f]{3}\b/gi, (c) =>
      nearestAllowedColour(c, brand)
    )
    out.push(`${key}:${value}`)
  }
  return out.join(';')
}

/** A block's rows as one email-safe section fragment the designer allows. */
export function adaptBlockHtml(rows: string, brand: BlockBrand) {
  // Parse inside a table so the block's rows and cells survive.
  const doc = parse(
    `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse">${rows}</table>`
  )
  const walk = (node: T.ParentNode) => {
    for (const child of node.childNodes) {
      if (!('tagName' in child)) continue
      child.attrs = child.attrs.flatMap((a) => {
        if (a.namespace) return []
        if (a.name === 'class')
          return a.value.split(/\s+/).includes('gr-col')
            ? [{ ...a, value: 'replica-column' }]
            : []
        if (!replicaAttrs.has(a.name)) return []
        if (a.name === 'style') {
          const value = cleanStyle(a.value, brand)
          return value ? [{ ...a, value }] : []
        }
        if (a.name === 'bgcolor')
          return [{ ...a, value: nearestAllowedColour(a.value, brand) }]
        return [a]
      })
      walk(child)
    }
  }
  const body = doc.childNodes
    .find((n): n is T.Element => 'tagName' in n && n.tagName === 'html')
    ?.childNodes.find(
      (n): n is T.Element => 'tagName' in n && n.tagName === 'body'
    )
  if (!body) return ''
  walk(body)
  return serialize(body).trim()
}

/** A block picked by the designer, drawn and adapted, or why it can't be. */
export function blockSection(
  type: BlockType,
  content: unknown,
  brand: BlockBrand
): { ok: true; html: string; block: Block } | { ok: false; error: string } {
  if (type === 'footer')
    return { ok: false, error: 'The footer is added automatically.' }
  const parsed = parseBlock(type, content)
  if (!parsed.ok) return parsed
  try {
    const rows = renderBlock(parsed.block, brand, 'klaviyo')
    const html = adaptBlockHtml(rows, brand)
    if (!html) return { ok: false, error: 'The block drew nothing.' }
    return { ok: true, html, block: parsed.block }
  } catch (error) {
    if (error instanceof BlockRenderError)
      return { ok: false, error: error.message }
    throw error
  }
}
