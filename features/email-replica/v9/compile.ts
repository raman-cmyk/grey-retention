import {
  parseFragment,
  serialize,
  type DefaultTreeAdapterTypes as T
} from 'parse5'
import { fontStack, safeColor, type BlockBrand } from '@/features/blocks/brand'
import { brandFooterHtml } from '@/features/brand-footer/render'
import { footerHtml } from '@/features/blocks/klaviyo-tags'
import { replicaAttrs, replicaCssProperty, replicaTags } from '../compile'
import { buildAnswer, type V9Build } from './contracts'

const escape = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        c
      ]!
  )
const markupTag =
  /<\/?(?:html|head|body|style|meta|link|script|iframe|object|form|svg)\b/i
const vmlTags = new Set([
  'v:rect',
  'v:roundrect',
  'v:oval',
  'v:fill',
  'v:stroke',
  'v:textbox',
  'v:image'
])
const vmlAttrs = new Set([
  'arcsize',
  'stroked',
  'strokecolor',
  'strokeweight',
  'fillcolor',
  'filled',
  'inset',
  'type',
  'color',
  'color2',
  'colors',
  'angle',
  'opacity',
  'opacity2',
  'aspect',
  'origin',
  'position',
  'size',
  'rotation'
])
const additionalStyles =
  /^(?:background(?:-image|-size|-position|-repeat)?|box-shadow|outline(?:-offset)?|mso-line-height-rule|text-decoration-(?:color|thickness)|text-underline-offset)$/
const msoComment = /^\[if (?:gte mso \d+|mso)\]>([\s\S]*?)<!\[endif\]$/i

type V9CompileOptions = {
  canvasWidth: number
  brand: BlockBrand
  assetUrls: ReadonlySet<string>
  links: ReadonlySet<string>
  /** IDs can only point to artifacts the worker actually rendered and stored. */
  bakes: ReadonlyMap<string, string>
  /** Exact, trusted strings from the app's Klaviyo snippet inventory. */
  snippets?: readonly string[]
  /** Verified brand stylesheets. */
  fonts?: readonly string[]
  forDelivery?: boolean
}

function https(value: string) {
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && !url.username && !url.password
  } catch {
    return false
  }
}

export class V9CompileError extends Error {}

export function compileV9Email(raw: V9Build, options: V9CompileOptions) {
  const build = buildAnswer.parse(raw)
  const { canvasWidth: width, brand } = options
  if (!Number.isInteger(width) || width <= 0 || width > 1200)
    throw new Error('The v9 build needs a measured canvas width.')
  const bakeIds = build.bakes.map((bake) => bake.id)
  if (
    new Set(bakeIds).size !== bakeIds.length ||
    bakeIds.some((id) => !https(options.bakes.get(id) ?? ''))
  )
    throw new Error('Every declared bake must have a unique stored image.')
  const owned = new Set([
    ...options.assetUrls,
    ...bakeIds.map((id) => options.bakes.get(id)!),
    ...[brand.logo, brand.logoOnDark].filter((v): v is string => !!v)
  ])
  const link = (value: string) =>
    https(value) && (brand.site === value || options.links.has(value))
  const asset = (value: string) => https(value) && owned.has(value)
  const style = (css: string) => {
    if (
      /\\|[{}<>@]|\/\*|(?:expression|var|image(?:-set)?|-webkit-image-set)\s*\(/i.test(
        css
      )
    )
      throw new V9CompileError(
        'Remove unsupported inline CSS syntax and keep the styles supported by email clients.'
      )
    for (const rule of css.split(';').filter((s) => s.trim())) {
      const colon = rule.indexOf(':')
      const key = rule.slice(0, colon).trim().toLowerCase()
      const value = rule.slice(colon + 1).trim()
      if (
        colon < 1 ||
        (!replicaCssProperty.test(key) && !additionalStyles.test(key))
      )
        throw new V9CompileError(
          /^[a-z-]{1,40}$/.test(key)
            ? `Replace the unsupported CSS property "${key}" with email-safe layout styles.`
            : 'Fix an invalid inline CSS declaration.'
        )
      const other = value.replace(
        /url\s*\(\s*(?:"([^"]+)"|'([^']+)'|([^\s)"']+))\s*\)/gi,
        (_match, a, b, c) => {
          if (!key.startsWith('background') || !asset(a ?? b ?? c))
            throw new Error(
              'The email uses a background outside its approved asset map.'
            )
          return ''
        }
      )
      if (/url\s*\(/i.test(other))
        throw new Error('The email includes an unreadable CSS URL.')
    }
  }
  const seenNodes = new Set<string>()
  const compileSection = (html: string) => {
    // Keep exact server-provided snippets out of HTML rewriting and reject all
    // other dynamic expressions. Never take the snippet inventory from AI.
    const placeholders = new Map<string, string>()
    for (const [index, approved] of [...(options.snippets ?? [])]
      .sort((a, b) => b.length - a.length)
      .entries()) {
      if (!approved || !html.includes(approved)) continue
      const token = `GROSV9SNIPPET${index}MARKER`
      if (html.includes(token))
        throw new Error('Reserved placeholder in the generated HTML.')
      placeholders.set(token, approved)
      html = html.replaceAll(approved, token)
    }
    if (markupTag.test(html) || /\{\{|\{%/.test(html))
      throw new Error(
        'The email contains document-level markup or an unapproved template expression.'
      )
    const check = (node: T.ChildNode, insideMso = false) => {
      if (node.nodeName === '#comment') {
        if (insideMso) throw new Error('Unexpected nested email comment.')
        const comment = node as T.CommentNode
        const vml = msoComment.exec(comment.data)
        if (!vml)
          throw new Error(
            'Only validated Outlook fallback markup is allowed in comments.'
          )
        const parsed = parseFragment(vml[1]!)
        parsed.childNodes.forEach((child) => check(child, true))
        if (options.forDelivery && /\sdata-product(?:-price)?=/i.test(vml[1]!))
          comment.data = comment.data.replace(vml[1]!, serialize(parsed))
        return
      }
      if (!('tagName' in node)) return
      const vml = insideMso && vmlTags.has(node.tagName)
      if (
        (!vml && !replicaTags.has(node.tagName)) ||
        node.namespaceURI !== 'http://www.w3.org/1999/xhtml'
      )
        throw new Error('The email contains unsupported or active HTML.')
      node.attrs = node.attrs.filter((attribute) => {
        const { name, value } = attribute
        if (name === 'data-product' || name === 'data-product-price') {
          if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/.test(value))
            throw new Error(
              'The email includes an invalid product identity marker.'
            )
          return !options.forDelivery
        }
        if (name === 'data-node') {
          if (
            insideMso ||
            !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/.test(value) ||
            seenNodes.has(value)
          )
            throw new Error(
              'The email contains an invalid or duplicate map node id.'
            )
          seenNodes.add(value)
          return !options.forDelivery
        }
        if (
          attribute.namespace ||
          name === 'class' ||
          (!replicaAttrs.has(name) &&
            name !== 'background' &&
            !(
              vml &&
              (vmlAttrs.has(name) ||
                (name === 'xmlns:v' &&
                  value === 'urn:schemas-microsoft-com:vml'))
            ))
        )
          throw new Error('The email contains an unsupported HTML attribute.')
        if (name === 'style') style(value)
        if (name === 'href' && !link(value))
          throw new Error('The email uses an unapproved link.')
        if (name === 'src' || name === 'background') {
          if (
            name === 'src' &&
            node.tagName === 'img' &&
            value.startsWith('bake:')
          ) {
            const bake = value.slice(5)
            if (!bakeIds.includes(bake))
              throw new Error('The email references a missing bake.')
            attribute.value = options.bakes.get(bake)!
          }
          if (!asset(attribute.value))
            throw new Error(
              'The email uses a photo outside its approved asset map.'
            )
        }
        return true
      })
      if (
        node.tagName === 'img' &&
        ['src', 'alt', 'height', 'width'].some(
          (name) =>
            !node.attrs.some(
              (attr) => attr.name === name && !!attr.value.trim()
            )
        )
      )
        throw new Error(
          'Every image needs an approved source, alt text and exact dimensions.'
        )
      node.childNodes.forEach((child) => check(child, insideMso))
    }
    const parsed = parseFragment(html)
    parsed.childNodes.forEach((n) => check(n))
    return [...placeholders].reduce(
      (result, [token, snippet]) => result.replaceAll(token, snippet),
      serialize(parsed)
    )
  }
  const sections = build.sections
    .map(({ ordinal, html }, i) => {
      if (ordinal !== i + 1)
        throw new Error('The v9 draft sections must be in map order.')
      let content: string
      try {
        content = compileSection(html)
      } catch (error) {
        if (error instanceof V9CompileError)
          throw new V9CompileError(`Section ${ordinal}. ${error.message}`)
        throw error
      }
      return `<tr data-replica-section="${ordinal}"><td>${content}</td></tr>`
    })
    .join('')
  const fonts = (options.fonts ?? [])
    .map((url) => {
      if (!https(url))
        throw new Error('The brand stylesheet has an invalid URL.')
      return `<link rel="stylesheet" href="${escape(url)}">`
    })
    .join('')
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escape(build.subject)}</title>${fonts}</head><body style="margin:0;padding:0;background-color:${safeColor(brand.background, '#ffffff')};color:${safeColor(brand.ink, '#111111')};font-family:${escape(fontStack(brand.font))}"><div data-replica-preview style="display:none;max-height:0;overflow:hidden">${escape(build.preview)}</div><table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td align="center"><table role="presentation" width="${width}" style="width:100%;max-width:${width}px" cellspacing="0" cellpadding="0">${sections}<tr><td>${brand.footer ? brandFooterHtml(brand, brand.footer, 'klaviyo') : footerHtml('klaviyo', brand.name)}</td></tr></table></td></tr></table></body></html>`
}
