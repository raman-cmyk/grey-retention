import { z } from 'zod'
import { createHash } from 'node:crypto'
import {
  blueprintSchema,
  partsOf,
  type Blueprint,
  type Section,
  type TextPart,
  type ImagePart,
  type ButtonPart,
  type Item
} from '@/features/email/design-engine/blueprint'
import type { SwapInput } from '@/features/email/design-engine/swap'
import { isBare } from '@/features/email/design-engine/stored'
import { wordsAllowed } from '@/features/email/design-engine/words'
import { inkOn } from '@/features/email/blocks/brand'
import {
  workspaceRevision,
  workspaceSchema,
  type BrandWorkspace
} from './workspace'
import type { ReferenceDesign } from './reference'

/** Explicit Remix mode: read hierarchy from a visual reference, compose with locked brand content.
 * This deliberately avoids treating flattened marketing artwork as editable text geometry.
 */
export function remixDesign(
  workspace: BrandWorkspace,
  jobId: string,
  referenceId: string,
  input: Omit<SwapInput, 'cropper' | 'keepLook'>
): ReferenceDesign {
  const w = workspaceSchema.parse(workspace)
  z.uuid().parse(jobId)
  z.uuid().parse(referenceId)
  const source = blueprintSchema.parse(input.source)
  if (!isBare(source)) throw new Error('bare_reference_required')
  if (input.brand.name !== w.name || input.brand.site !== w.site)
    throw new Error('wrong_brand_context')
  const visuals = source.sections
    .flatMap((s) => partsOf(s.items))
    .filter((p) => p.type === 'image' && p.height >= 100)
  if (!visuals.length) throw new Error('visual_reference_required')
  const products = input.products.filter((p) => p.photo).slice(0, 2)
  const hero = input.brand.photos?.[0] ?? products[0]?.photo
  if (!hero) throw new Error('brand_photo_required')
  const headline = input.words.headline[0],
    body = input.words.body[0],
    cta = input.words.button[0]
  if (!headline || !body || !cta)
    throw new Error('locked_campaign_copy_required')
  for (const words of [
    ...input.words.headline,
    ...input.words.body,
    ...input.words.button
  ])
    if (!wordsAllowed(words, input.rules))
      throw new Error('campaign_copy_not_allowed')
  const family = input.brand.bodyFont,
    heading = input.brand.headingFont
  const type = (
    text: string,
    role: TextPart['role'],
    size = 16,
    color = w.colors.ink,
    width = 512,
    x = 44,
    gapBefore = 20
  ): TextPart => ({
    type: 'text',
    role,
    runs: [{ text }],
    font: {
      family: role === 'headline' || role === 'subheadline' ? heading : family,
      size,
      weight: 400,
      lineHeight: Math.round(size * 1.45),
      italic: false,
      letterSpacing: 0,
      transform: 'none'
    },
    color,
    align: 'left',
    lines: 1,
    x,
    width,
    height:
      Math.ceil(text.length / Math.max(15, width / (size * 0.54))) *
      size *
      1.45,
    gapBefore
  })
  const image = (
    src: string,
    width: number,
    height: number,
    x = 0,
    gapBefore = 0,
    role: ImagePart['role'] = 'hero_photo'
  ): ImagePart => ({
    type: 'image',
    role,
    src,
    href: w.site,
    alt:
      role === 'logo'
        ? w.name + ' logo'
        : role === 'hero_photo'
          ? w.name + ' skincare collection'
          : 'Product from ' + w.name,
    width,
    height,
    x,
    gapBefore,
    radius: 0
  })
  const button = (
    color = w.colors.ink,
    background = w.colors.accent
  ): ButtonPart => ({
    type: 'button',
    role: 'main_button',
    label: cta,
    href: w.site,
    font: {
      family,
      size: 14,
      weight: 700,
      lineHeight: 21,
      italic: false,
      letterSpacing: 0.4,
      transform: 'none'
    },
    color,
    background,
    width: 260,
    height: 50,
    x: 44,
    gapBefore: 24,
    radius: input.brand.tokens?.['radius.button'].value ?? 8,
    border: null,
    lines: 1
  })
  const sections: Section[] = []
  const section = (
    kind: Section['kind'],
    items: Section['items'],
    background = w.colors.paper,
    bottom = 40
  ) => {
    sections.push({
      ordinal: sections.length + 1,
      kind,
      items,
      width: 600,
      height: 100,
      x: 0,
      gapBefore: 0,
      background,
      around: background,
      bottom,
      unsupported: null
    })
  }
  section(
    'header',
    [
      input.brand.logo
        ? image(input.brand.logo.src, 180, 50, 44, 32, 'logo')
        : type(w.name.toUpperCase(), 'logo', 16, w.colors.ink, 512, 44, 32)
    ],
    w.colors.paper,
    10
  )
  const heroHeight = Math.round(
    Math.max(300, Math.min(420, visuals[0]!.height * 0.5))
  )
  // The visual reference determines hero-led vs product-led hierarchy, not competitor claims.
  section('hero', [
    type(
      input.words.eyebrow?.[0] ?? 'THE EVERYDAY COLLECTION',
      'eyebrow',
      11,
      w.colors.ink
    ),
    type(headline, 'headline', 48),
    type(body, 'body', 17),
    button(inkOn(w.colors.accent)),
    image(hero.src, 600, heroHeight, 0, 36)
  ])
  if (
    source.sections.some(
      (s) => s.kind === 'columns' || s.kind === 'product_grid'
    ) &&
    products.length === 2
  ) {
    section('product_grid', [
      type(input.words.headline[1] ?? 'Find your everyday', 'subheadline', 28),
      {
        type: 'row',
        gapBefore: 28,
        height: 360,
        keepOnPhone: false,
        columns: products.map((p, i) => ({
          x: 44 + i * 268,
          y: 0,
          width: 244,
          height: 360,
          background: null,
          radius: 0,
          border: null,
          bottom: 0,
          items: [
            image(p.photo!.src, 244, 244, 0, 0, 'product_photo'),
            type(p.title, 'product_name', 16, w.colors.ink, 244, 0, 16),
            type(p.price, 'price', 14, w.colors.ink, 244, 0, 8)
          ]
        }))
      }
    ])
  }
  if (input.words.body[1])
    section(
      'text',
      [
        type(
          input.words.headline[2] ?? 'A moment for you.',
          'subheadline',
          32,
          w.colors.paper
        ),
        type(input.words.body[1], 'body', 17, w.colors.paper)
      ],
      w.colors.ink,
      44
    )
  section(
    'button',
    [
      type(
        input.words.caption?.[0] ?? 'Explore the collection',
        'subheadline',
        24
      ),
      button(inkOn(w.colors.accent))
    ],
    w.colors.paper,
    44
  )
  const footer = type(
    w.name +
      ' · Store address supplied by GROS at delivery\nUnsubscribe · Preferences · View in browser',
    'footer_text',
    11,
    w.colors.ink
  )
  footer.runs = [
    { text: w.name, tag: 'organization' },
    { text: '\n' },
    { text: 'Store address supplied at delivery', tag: 'address' },
    { text: '\n' },
    { text: 'Unsubscribe', tag: 'unsubscribe' },
    { text: ' · ' },
    { text: 'Preferences', tag: 'preferences' },
    { text: ' · ' },
    { text: 'View in browser', tag: 'web_view' }
  ]
  section('footer', [footer], w.colors.paper, 28)
  const blueprint: Blueprint = blueprintSchema.parse({
    version: 1,
    width: 600,
    page: w.colors.paper,
    body: w.colors.paper,
    sections,
    bottom: 0,
    margin: { top: 0, bottom: 0 }
  })
  const assetUrls = [
    ...new Set(
      blueprint.sections
        .flatMap((s) => partsOf(s.items))
        .flatMap((p) => (p.type === 'image' && p.src ? [p.src] : []))
    )
  ]
  for (const url of assetUrls) {
    const u = new URL(url)
    if (u.protocol !== 'https:' || u.username || u.password)
      throw new Error('https_brand_asset_required')
  }
  // A concise source map, without repeating the source's words or flattened artwork.
  const structureItems = (items: Item[]): Item[] =>
    items.map((p) => {
      if (p.type === 'row')
        return {
          ...p,
          columns: p.columns.map((c) => ({
            ...c,
            items: structureItems(c.items)
          }))
        }
      if (p.type === 'text')
        return { ...p, runs: [{ text: p.role.replaceAll('_', ' ') }] }
      if (p.type === 'button')
        return { ...p, label: 'Call to action', href: null }
      if (p.type === 'image')
        return { ...p, src: null, href: null, alt: 'Reference image area' }
      return p
    })
  const structure: Blueprint = {
    ...source,
    sections: source.sections.map((s) => ({
      ...s,
      unsupported: null,
      items: structureItems(s.items)
    }))
  }

  return {
    tenantId: w.tenantId,
    jobId,
    referenceId,
    referenceRevision: createHash('sha256')
      .update(JSON.stringify(source))
      .digest('hex'),
    brandRevision: workspaceRevision(w),
    blueprint,
    structure,
    assetUrls
  }
}

/** Structural quality gate. Visual review remains required; these checks alone do not prove taste. */
export function designProblems(blueprint: Blueprint): string[] {
  const parts = blueprint.sections.flatMap((s) => partsOf(s.items)),
    problems: string[] = []
  if (!parts.some((p) => p.role === 'headline' && p.type === 'text'))
    problems.push('headline_missing')
  if (!parts.some((p) => p.role === 'logo')) problems.push('brand_mark_missing')
  if (!parts.some((p) => p.type === 'button')) problems.push('cta_missing')
  const copy = parts
    .filter(
      (p): p is TextPart =>
        p.type === 'text' && !['footer_text', 'legal', 'price'].includes(p.role)
    )
    .map((p) =>
      p.runs
        .map((r) => r.text)
        .join('')
        .trim()
        .toLowerCase()
    )
    .filter((t) => t.length > 30)
  if (new Set(copy).size !== copy.length) problems.push('repeated_copy')
  return problems
}
