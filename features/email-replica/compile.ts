import { parseFragment, type DefaultTreeAdapterTypes as T } from 'parse5'
import type { Store } from '@/features/email-build/ports'
import { fontStack, safeColor } from '@/features/blocks/brand'
import { brandFooterHtml } from '@/features/brand-footer/render'
import { footerHtml } from '@/features/blocks/klaviyo-tags'
import { hardProblems } from '@/features/email-build/hard-checks'
import { checkCopy } from '@/features/copy-qa/check'
import { readEmail } from '@/features/design-engine/leaks'
import type { ReplicaOutput } from './contracts'
import type { ReplicaSource } from './source'
import { studioFonts } from '@/features/studio/design-step'
import { replicaLinkIssues } from './link-issues'
import { photoCropIssues } from './photo-crop'
import type { DesignPhoto } from '@/features/photo-tags/tags'

type ReplicaStore = Pick<
  Store,
  'brand' | 'products' | 'facts' | 'fonts' | 'confirmed'
> & {
  /** PHOTO-TAG-001: every brand photo the designer may use, with its tags. */
  photos?: readonly DesignPhoto[]
  /** Cut-out placeholder address → its real (signed) link. */
  cutoutLinks?: Readonly<Record<string, string>>
}

/**
 * A product cut-out's stable address while the email is designed and
 * checked. Its real link is signed (it changes on every read), so the
 * compiled email swaps this for it (`compileReplica`).
 */
export const cutoutPlaceholder = (productId: string) =>
  `https://cutouts.gros.invalid/${encodeURIComponent(productId)}.png`
type Offers = {
  maxDiscountPercent: number
  codes: { code: string; percent: number; expiresAt: string | null }[]
}
const escape = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        c
      ]!
  )
export const replicaTags = new Set([
  'table',
  'thead',
  'tbody',
  'tfoot',
  'tr',
  'td',
  'th',
  'div',
  'span',
  'p',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'a',
  'img',
  'br',
  'hr',
  'strong',
  'b',
  'em',
  'i',
  'u',
  's',
  'small',
  'ul',
  'ol',
  'li'
])
export const replicaAttrs = new Set([
  'style',
  'href',
  'src',
  'alt',
  'width',
  'height',
  'align',
  'valign',
  'cellpadding',
  'cellspacing',
  'border',
  'colspan',
  'rowspan',
  'role',
  'class',
  'bgcolor',
  'title'
])
export const replicaCssProperty =
  /^(?:color|background-color|font-(?:family|size|weight|style)|line-height|letter-spacing|text-(?:align|decoration|transform)|(?:padding|margin)(?:-(?:top|right|bottom|left))?|(?:(?:max|min)-)?(?:width|height)|border(?:-(?:top|right|bottom|left))?(?:-(?:width|style|color))?|border-radius|border-collapse|border-spacing|vertical-align|display|overflow|box-sizing|object-fit|object-position|white-space|word-break)$/

const https = (value: string) => {
  try {
    const u = new URL(value)
    return u.protocol === 'https:' && !u.username && !u.password
  } catch {
    return false
  }
}
export function replicaAssets(store: ReplicaStore) {
  return new Set(
    [
      store.brand.logo,
      store.brand.logoOnDark,
      ...store.products.map((p) => p.image),
      store.confirmed?.lifestylePhoto?.image,
      store.confirmed?.founder?.photo?.image,
      ...(store.confirmed?.customerPhotos ?? []).map((photo) => photo.image),
      ...(store.photos ?? []).map((photo) => photo.url)
    ].filter((v): v is string => !!v && https(v))
  )
}
/** The brand palette's colours, white and black (lower-case #rrggbb). */
export function replicaPalette(brand: ReplicaStore['brand']) {
  return [
    ...new Set(
      [
        brand.ink,
        brand.background,
        brand.accent,
        brand.dark,
        '#ffffff',
        '#000000'
      ].map((v) => safeColor(v, '#000000'))
    )
  ]
}

/** A colour a section may use: the palette or a neutral grey. */
export function replicaColourCheck(brand: ReplicaStore['brand']) {
  const palette = new Set(replicaPalette(brand))
  return (value: string) => {
    const hex =
      value.length === 4 ? safeColor(value, '#000000') : value.toLowerCase()
    return palette.has(hex) || /^#([0-9a-f]{2})\1\1$/i.test(hex)
  }
}

/** Every check one section's HTML must pass (exported for Designer v2). */
export function fragmentIssues(html: string, store: ReplicaStore) {
  const issues: string[] = []
  const add = (message: string) => {
    if (!issues.includes(message)) issues.push(message)
  }
  const ownImages = replicaAssets(store)
  const ownLinks = new Set(
    [store.brand.site, ...store.products.map((p) => p.url)].filter(https)
  )
  const colourOk = replicaColourCheck(store.brand)
  const walk = (node: T.ParentNode | T.ChildNode, depth = 0) => {
    if (depth > 60) {
      add('Simplify markup nested more than 60 levels.')
      return
    }
    if (node.nodeName === '#comment')
      add('Remove HTML comments and conditional markup.')
    if ('tagName' in node) {
      if (
        !replicaTags.has(node.tagName) ||
        node.namespaceURI !== 'http://www.w3.org/1999/xhtml'
      )
        add(
          'Use only email-safe HTML fragments; remove active or document-level elements.'
        )
      for (const a of node.attrs) {
        if (a.namespace || !replicaAttrs.has(a.name))
          add('Remove unsupported HTML attributes and event handlers.')
        if (
          a.name === 'src' &&
          (node.tagName !== 'img' || !ownImages.has(a.value))
        )
          add(
            'Every image must use an exact supplied brand or catalog image URL.'
          )
        if (a.name === 'href' && !ownLinks.has(a.value))
          add('Every link must use an exact supplied brand or product URL.')
        if (a.name === 'class' && a.value !== 'replica-column')
          add('Only replica-column is supported as a CSS class.')
        if (a.name === 'bgcolor' && !colourOk(a.value))
          add('Map every colour to the brand palette or a neutral grey.')
        if (a.name === 'style') {
          if (
            /url\s*\(|@|\\|[<>]|expression|var\s*\(|(?:rgba?|hsla?)\s*\(/i.test(
              a.value
            )
          )
            add(
              'Use simple inline CSS with no URLs, escapes, variables or dynamic functions; use hex colours.'
            )
          for (const declaration of a.value
            .split(';')
            .filter((s) => s.trim())) {
            const split = declaration.indexOf(':')
            const key = declaration.slice(0, split).trim().toLowerCase()
            const value = declaration.slice(split + 1).trim()
            if (split < 1 || !replicaCssProperty.test(key))
              add(
                'Remove unsupported CSS properties; keep email-safe layout styles.'
              )
            for (const colour of value.match(/#[\da-f]{3,8}\b/gi) ?? [])
              if (!colourOk(colour))
                add('Map every colour to the brand palette or a neutral grey.')
            if (
              /color$/.test(key) &&
              !/^#[\da-f]{3}(?:[\da-f]{3})?$/i.test(value) &&
              value !== 'transparent'
            )
              add('Use palette hex colours rather than named colours.')
            if (key === 'font-family') {
              const families = value
                .split(',')
                .map((v) => v.replace(/["']/g, '').trim().toLowerCase())
              const allowed = new Set(
                [
                  store.brand.font,
                  ...(store.fonts ?? []).map((f) => f.family),
                  'Arial',
                  'Helvetica',
                  'sans-serif',
                  'serif',
                  'Georgia',
                  'Verdana',
                  'Tahoma',
                  'Times New Roman',
                  'Times'
                ].map((s) => s.toLowerCase())
              )
              if (families.some((f) => !allowed.has(f)))
                add(
                  'Use the saved brand font with common email-safe fallbacks.'
                )
            }
            if (
              key === 'font-size' &&
              (!/^\d+(?:\.\d+)?px$/.test(value) ||
                Number.parseFloat(value) < 14)
            )
              add(
                'Keep live email text at least 14px; shorten copy rather than shrinking it.'
              )
          }
        }
      }
    }
    if ('childNodes' in node)
      for (const child of node.childNodes) walk(child, depth + 1)
  }
  // Parse5 can repair document-level tags away; reject those before parsing.
  if (/<\/?(?:html|head|body|style|meta|link)\b/i.test(html))
    add(
      'Each section must be an inner HTML fragment without document or style tags.'
    )
  if (/[{}]/.test(html))
    add(
      'Remove template variables; the compiler supplies the required Klaviyo footer.'
    )
  walk(parseFragment(html))
  return issues
}

export function compileReplica(output: ReplicaOutput, store: ReplicaStore) {
  const b = store.brand
  const faces = (studioFonts(store.fonts) ?? [])
    .map(
      (f) =>
        `@font-face{font-family:"${f.family}";src:url("${new URL(f.url).href}");font-weight:${f.weight ?? 400};font-style:${f.italic ? 'italic' : 'normal'};font-display:swap}`
    )
    .join('')
  const links = Object.entries(store.cutoutLinks ?? {})
  const sections = output.sections
    .map((s) => {
      let html = s.html
      for (const [placeholder, real] of links)
        html = html.replaceAll(placeholder, escape(real))
      return `<tr data-replica-section="${s.ordinal}"><td style="padding:0">${html}</td></tr>`
    })
    .join('')
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escape(output.subject)}</title><style>${faces}@media(max-width:480px){.replica-column{display:block!important;width:100%!important;box-sizing:border-box!important}img{max-width:100%!important;height:auto!important}}</style></head><body style="margin:0;padding:0;background-color:${safeColor(b.background, '#ffffff')};color:${safeColor(b.ink, '#111111')};font-family:${escape(fontStack(b.font))};font-size:16px;line-height:1.5"><div data-replica-preview style="display:none;max-height:0;overflow:hidden">${escape(output.preview)}</div><table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td align="center"><table role="presentation" width="600" cellspacing="0" cellpadding="0" style="width:100%;max-width:600px">${sections}${b.footer ? `<tr><td>${brandFooterHtml(b, b.footer, 'klaviyo')}</td></tr>` : `<tr><td style="padding:24px;font-size:14px;line-height:21px;text-align:center">${footerHtml('klaviyo', b.name)}</td></tr>`}</table></td></tr></table></body></html>`
}

const words = (s: string) =>
  (s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).join(' ')
export function replicaIssues(
  output: ReplicaOutput,
  source: ReplicaSource,
  store: ReplicaStore,
  offers: Offers,
  at: string
) {
  const issues = output.sections.flatMap((s) => [
    ...fragmentIssues(s.html, store),
    ...replicaLinkIssues(s.html, store).map(
      (issue) => `Section ${s.ordinal}: ${issue}`
    ),
    ...photoCropIssues(s.html, store.photos ?? [], s.ordinal)
  ])
  const expected = source.sections.map((s) => s.ordinal)
  const ordinals = output.sections.map((s) => s.ordinal)
  if (
    new Set(ordinals).size !== ordinals.length ||
    (expected.length
      ? JSON.stringify(expected) !== JSON.stringify(ordinals)
      : ordinals.some((v, i) => v !== i + 1))
  )
    issues.push(
      'Preserve every reference section exactly once in its original top-to-bottom order.'
    )
  const html = compileReplica(output, store)
  const visibleText = [
    output.subject,
    output.preview,
    ...readEmail(html).texts
  ].join(' ')
  const amounts = (text: string) =>
    [
      ...text.matchAll(
        /(?:[$€£₹]\s*|\b(?:USD|AUD|CAD|NZD|NPR|INR|EUR|GBP|AED)\s*)[\d,]+(?:\.\d{1,2})?/gi
      )
    ].map(([v]) => Number(v.replace(/[^\d.]/g, '')))
  const knownAmounts = new Set(
    store.products.flatMap((p) =>
      amounts(p.price + ' ' + (p.compareAtIsSale ? (p.compareAt ?? '') : ''))
    )
  )
  for (const claim of store.facts.approvedClaims)
    for (const n of amounts(claim)) knownAmounts.add(n)
  if (store.facts.freeShipping && typeof store.facts.freeShipping === 'object')
    knownAmounts.add(store.facts.freeShipping.over)
  if (amounts(visibleText).some((n) => !knownAmounts.has(n)))
    issues.push(
      'Use only prices and money amounts verified in the supplied catalog and brand facts.'
    )
  const own = words(
    JSON.stringify([
      store.brand.name,
      store.brand.site,
      store.products,
      store.facts
    ])
  )
  const visible = words(visibleText)
  for (const name of source.names) {
    const n = words(name)
    if (n && !own.includes(n) && ` ${visible} `.includes(` ${n} `))
      issues.push(
        'Remove the reference brand name from the copy and image descriptions.'
      )
  }
  if (source.html) {
    const from = words(
      [source.subject, ...readEmail(source.html).texts].join(' ')
    ).split(' ')
    for (let i = 0; i + 6 <= from.length; i++) {
      const phrase = from.slice(i, i + 6).join(' ')
      if (!own.includes(phrase) && visible.includes(phrase)) {
        issues.push('Rewrite copied reference phrases in the brand voice.')
        break
      }
    }
  }
  const qa = checkCopy({
    draft: {
      subject: output.subject,
      preview: output.preview,
      blocks: output.sections.map((s) => ({
        id: String(s.ordinal),
        text: s.html
      }))
    },
    facts: store.facts,
    ...offers,
    productNames: store.products.map((p) => p.title),
    sendAt: at
  })
  issues.push(...qa.failures.map((f) => f.reason))
  issues.push(
    ...hardProblems(html, {
      maxDiscountPercent: offers.maxDiscountPercent,
      known: store.products.map((p) => p.title),
      brandName: store.brand.name,
      subject: output.subject,
      preheader: output.preview
    }).map((p) => p.problem)
  )
  return [...new Set(issues)].slice(0, 20)
}
