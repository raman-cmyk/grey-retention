import { z } from 'zod'
import { parseBlock, isBlockType } from '@/features/email/blocks/catalog'
import type { BlockBrand } from '@/features/email/blocks/brand'
import { safeColor, inkOn } from '@/features/email/blocks/brand'
import {
  blueprintSchema,
  type Blueprint,
  type Item,
  type Section,
  type TextPart,
  type ImagePart
} from '@/features/email/design-engine/blueprint'
/** All locked block content is retained. This compiles native geometry, not HTML. */
export function blocksDocument(
  blocks: unknown[],
  brand: BlockBrand
): Blueprint {
  const paper = safeColor(brand.background, '#ffffff'),
    ink = safeColor(brand.ink, '#222222'),
    accent = safeColor(brand.accent, '#222222')
  const sections: Section[] = []
  const font = (size: number, weight = 400) => ({
    family: brand.font,
    size,
    weight,
    lineHeight: size * 1.5,
    italic: false,
    letterSpacing: 0,
    transform: 'none' as const
  })
  const text = (value: string, key: string, width = 512, x = 44): TextPart => {
    const role =
      key === 'headline'
        ? 'headline'
        : ['heading', 'title'].includes(key)
          ? 'subheadline'
          : key === 'price'
            ? 'price'
            : key === 'compareAt'
              ? 'old_price'
              : key === 'eyebrow'
                ? 'eyebrow'
                : 'body'
    const size =
      role === 'headline'
        ? 42
        : role === 'subheadline'
          ? 26
          : role === 'eyebrow'
            ? 12
            : 16
    return {
      type: 'text',
      role,
      x,
      width,
      height: Math.max(
        size * 1.5,
        Math.ceil(value.length / (width / (size * 0.55))) * size * 1.5
      ),
      gapBefore: 18,
      runs: [{ text: value, ...(key === 'compareAt' ? { strike: true } : {}) }],
      font: font(size),
      color: ink,
      align: 'left',
      lines: 1
    }
  }
  const image = (src: string, alt: string, width = 512, x = 44): ImagePart => ({
    type: 'image',
    role: 'photo',
    src,
    alt,
    href: brand.site,
    x,
    width,
    height: width,
    gapBefore: 20,
    radius: 0
  })
  function content(
    value: Record<string, unknown>,
    width = 512,
    x = 44
  ): Item[] {
    const parts: Item[] = []
    for (const [key, v] of Object.entries(value)) {
      if (
        ['alt', 'url', 'href', 'picture', 'fonts'].includes(key) ||
        v === null ||
        v === undefined
      )
        continue
      if (key === 'image' && typeof v === 'string') {
        parts.push(
          image(
            v,
            typeof value.alt === 'string' ? value.alt : brand.name,
            width,
            x
          )
        )
        continue
      }
      if (
        (key === 'cta' || key === 'label') &&
        typeof v === 'string' &&
        typeof value.url === 'string'
      ) {
        parts.push({
          type: 'button',
          role: 'main_button',
          label: v,
          href: value.url,
          x,
          width: Math.min(width, 260),
          height: 50,
          gapBefore: 24,
          font: font(14, 700),
          color: inkOn(accent),
          background: accent,
          radius: 8,
          border: null,
          lines: 1
        })
        continue
      }
      if (typeof v === 'string') {
        parts.push(text(v, key, width, x))
        continue
      }
      if (Array.isArray(v)) {
        if (['products', 'photos', 'tiles'].includes(key) && v.length) {
          for (let at = 0; at < v.length; at += 2) {
            const list = v.slice(at, at + 2),
              cw = (width - 24) / list.length
            parts.push({
              type: 'row',
              gapBefore: 24,
              height: 400,
              keepOnPhone: false,
              columns: list.map((child, i) => ({
                x: x + i * (cw + 24),
                y: 0,
                width: cw,
                height: 400,
                background: null,
                radius: 0,
                border: null,
                items: content(
                  z.record(z.string(), z.unknown()).parse(child),
                  cw,
                  0
                ),
                bottom: 12
              }))
            })
          }
        } else
          for (const child of v) {
            if (typeof child === 'string')
              parts.push(text(child, key, width, x))
            else if (Array.isArray(child))
              for (const line of child)
                if (typeof line === 'string')
                  parts.push(text(line, key, width, x))
                else throw new Error('unsupported_locked_copy')
            else
              parts.push(
                ...content(
                  z.record(z.string(), z.unknown()).parse(child),
                  width,
                  x
                )
              )
          }
      } else if (typeof v === 'object')
        parts.push(
          ...content(z.record(z.string(), z.unknown()).parse(v), width, x)
        )
      else if (typeof v === 'number') parts.push(text(String(v), key, width, x))
    }
    return parts
  }
  for (const raw of blocks) {
    const candidate = z
      .object({ type: z.string(), content: z.unknown() })
      .parse(raw)
    if (!isBlockType(candidate.type)) throw new Error('invalid_locked_block')
    const parsed = parseBlock(candidate.type, candidate.content)
    if (!parsed.ok) throw new Error('invalid_locked_block')
    const block = parsed.block
    let items = content(block.content as Record<string, unknown>)
    if (block.type === 'header_logo')
      items = [
        brand.logo
          ? {
              ...image(brand.logo, brand.name + ' logo', 180, 44),
              height: 50,
              role: 'logo'
            }
          : { ...text(brand.name.toUpperCase(), 'brand'), role: 'logo' }
      ]
    if (block.type === 'footer') {
      const footer = text(brand.name, 'footer')
      footer.role = 'footer_text'
      footer.font = font(11)
      footer.runs = [
        { text: brand.name, tag: 'organization' },
        { text: '\n' },
        { text: 'Store address supplied at delivery', tag: 'address' },
        { text: '\n' },
        { text: 'Unsubscribe', tag: 'unsubscribe' },
        { text: ' · ' },
        { text: 'Preferences', tag: 'preferences' },
        { text: ' · ' },
        { text: 'View in browser', tag: 'web_view' }
      ]
      items.push(footer)
    }
    sections.push({
      ordinal: sections.length + 1,
      kind:
        block.type === 'header_logo'
          ? 'header'
          : block.type === 'footer'
            ? 'footer'
            : 'mixed',
      gapBefore: 0,
      x: 0,
      width: 600,
      height: 100,
      background: paper,
      around: paper,
      items,
      bottom: 32,
      unsupported: null
    })
  }
  return blueprintSchema.parse({
    version: 1,
    width: 600,
    page: paper,
    body: paper,
    sections,
    bottom: 0,
    margin: { top: 0, bottom: 0 }
  })
}
