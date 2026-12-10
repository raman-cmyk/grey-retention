import { parseFragment, type DefaultTreeAdapterTypes as T } from 'parse5'

/** Authored layout evidence, not a claim that a browser measured these boxes. */
export type ReferenceSectionBlueprint = {
  version: 'html-structure-v1'
  /** Redacted HTML-shaped map. Never render this map as an email. */
  layout: string
  metrics: {
    columns: number
    images: number
    headings: number
    links: number
    words: number
  }
  /** The source is unusually complex; use the full visual to resolve it. */
  truncated: boolean
}

const layoutTags = new Set([
  'table',
  'thead',
  'tbody',
  'tfoot',
  'tr',
  'td',
  'th',
  'div',
  'section',
  'header',
  'footer',
  'center',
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
  'ul',
  'ol',
  'li',
  'span',
  'strong',
  'b',
  'em',
  'i'
])
const skipped = new Set([
  'script',
  'style',
  'template',
  'head',
  'title',
  'noscript'
])
const maxDepth = 100
const maxLayoutChars = 7000
const attr = (el: T.Element, name: string) =>
  el.attrs.find((a) => a.name === name)?.value ?? ''
const elements = (el: T.ParentNode) =>
  el.childNodes.filter((n): n is T.Element => 'tagName' in n)
const utilityLabel =
  /^(?:(?:follow(?: us)?(?: on)?|visit|find us on)\s+)?(?:instagram|facebook|tiktok|tik tok|youtube|you tube|pinterest|twitter|linkedin|snapchat|threads|ig|fb|tt|yt|x|unsubscribe|(?:manage |update |email )?preferences|view (?:this email |it )?in (?:your )?browser|privacy(?: policy)?|terms(?: (?:of service|and conditions))?)(?:\s+(?:icon|logo|page|profile))?$/i
const utilityWords = (value: string) =>
  utilityLabel.test(value.replace(/\s+/g, ' ').trim())
const hiddenElement = (el: T.Element) =>
  el.attrs.some((a) => a.name === 'hidden') ||
  /(?:^|;)\s*(?:display\s*:\s*none|visibility\s*:\s*hidden|opacity\s*:\s*0(?:\s|;|$))/i.test(
    attr(el, 'style')
  )

/** Small, positively labelled social/legal controls are not product photos. */
function utilityImage(el: T.Element) {
  if (el.tagName !== 'img') return false
  const dimension = (name: 'width' | 'height') => {
    const value = attr(el, name).trim()
    const inline = new RegExp(
      `(?:^|;)\\s*${name}\\s*:\\s*(\\d+(?:\\.\\d+)?)px\\b`,
      'i'
    ).exec(attr(el, 'style'))
    if (/^\d+(?:\.\d+)?(?:px)?$/.test(value)) return Number.parseFloat(value)
    return inline ? Number(inline[1]) : null
  }
  const sizes = [dimension('width'), dimension('height')].filter(
    (v): v is number => v !== null
  )
  if (!sizes.length || sizes.some((value) => value <= 0 || value > 120))
    return false
  const labels = ['alt', 'title', 'aria-label'].map((name) => attr(el, name))
  let parent = el.parentNode
  for (
    let depth = 0;
    parent && depth < 8;
    depth++, parent = 'parentNode' in parent ? parent.parentNode : null
  ) {
    if (!('tagName' in parent) || parent.tagName !== 'a') continue
    labels.push(attr(parent, 'aria-label'), attr(parent, 'title'))
    const text: string[] = []
    const read = (node: T.ParentNode, level: number) => {
      if (level > 20) return
      for (const child of node.childNodes) {
        if (child.nodeName === '#text') text.push((child as T.TextNode).value)
        else if ('tagName' in child && !skipped.has(child.tagName))
          read(child, level + 1)
      }
    }
    read(parent, 0)
    labels.push(text.join(' '))
    break
  }
  return labels.some(utilityWords)
}

const length = /^-?\d+(?:\.\d+)?(?:px|%|em|rem)?$/i
const dimensions = /^(?:\d+(?:\.\d+)?(?:px|%|em|rem)?|auto)$/i
function safeNumbers(value: string) {
  const tokens = value.trim().split(/\s+/)
  return (
    tokens.length <= 4 &&
    tokens.every(
      (v) => length.test(v) && Math.abs(Number.parseFloat(v)) <= 20000
    )
  )
}
function tone(value: string): string | null {
  const named: Record<string, string> = {
    black: '#000000',
    white: '#ffffff',
    ivory: '#fffff0',
    transparent: 'transparent',
    grey: '#808080',
    gray: '#808080'
  }
  const input = named[value] ?? value
  if (input === 'transparent') return 'transparent'
  const hex = /^#([\da-f]{3}|[\da-f]{6})$/i.exec(input)
  const rgb = /^rgb\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*\)$/i.exec(
    input
  )
  let channels: number[] | null = null
  if (hex) {
    const full =
      hex[1]!.length === 3
        ? hex[1]!
            .split('')
            .map((c) => c + c)
            .join('')
        : hex[1]!
    channels = [0, 2, 4].map((at) =>
      Number.parseInt(full.slice(at, at + 2), 16)
    )
  } else if (rgb) channels = rgb.slice(1).map(Number)
  if (!channels || channels.some((c) => c > 255)) return null
  const brightness =
    (channels[0]! * 299 + channels[1]! * 587 + channels[2]! * 114) / 1000
  return brightness < 90 ? 'dark' : brightness > 210 ? 'light' : 'mid'
}

/** Only structural CSS enters the map; source identifiers, fonts and URLs do not. */
function geometryStyle(style: string) {
  const kept: string[] = []
  for (const declaration of style.split(';')) {
    const at = declaration.indexOf(':')
    if (at < 1) continue
    const name = declaration.slice(0, at).trim().toLowerCase()
    const value = declaration
      .slice(at + 1)
      .replace(/!important/gi, '')
      .trim()
      .toLowerCase()
    if (value.length > 100 || /url\s*\(|[<>\\@{}]/i.test(value)) continue
    if (
      /^(?:padding|margin)(?:-(?:top|right|bottom|left))?$|^(?:border-radius|border-width|border-spacing)$/.test(
        name
      )
    ) {
      if (safeNumbers(value)) kept.push(`${name}:${value}`)
    } else if (/^(?:(?:min|max)-)?(?:width|height)$/.test(name)) {
      if (
        dimensions.test(value) &&
        (value === 'auto' || Number.parseFloat(value) <= 20000)
      )
        kept.push(`${name}:${value}`)
    } else if (/^(?:font-size|letter-spacing)$/.test(name)) {
      if (length.test(value) && Math.abs(Number.parseFloat(value)) <= 200)
        kept.push(`${name}:${value}`)
    } else if (name === 'line-height') {
      if (
        (length.test(value) && Number.parseFloat(value) <= 400) ||
        value === 'normal'
      )
        kept.push(`${name}:${value}`)
    } else if (name === 'font-weight') {
      if (/^[1-9]00$|^(?:normal|bold|bolder|lighter)$/.test(value))
        kept.push(`${name}:${value}`)
    } else if (name === 'text-align') {
      if (/^(?:left|right|center|justify)$/.test(value))
        kept.push(`${name}:${value}`)
    } else if (name === 'vertical-align') {
      if (/^(?:top|middle|bottom|baseline)$/.test(value))
        kept.push(`${name}:${value}`)
    } else if (name === 'display') {
      if (
        /^(?:block|inline|inline-block|table|table-cell|flex|grid)$/.test(value)
      )
        kept.push(`${name}:${value}`)
    } else if (name === 'float') {
      if (/^(?:left|right|none)$/.test(value)) kept.push(`${name}:${value}`)
    } else if (name === 'text-transform') {
      if (/^(?:uppercase|lowercase|capitalize|none)$/.test(value))
        kept.push(`${name}:${value}`)
    } else if (name === 'font-style') {
      if (/^(?:italic|normal|oblique)$/.test(value))
        kept.push(`${name}:${value}`)
    } else if (name === 'object-fit') {
      if (/^(?:contain|cover|fill|none|scale-down)$/.test(value))
        kept.push(`${name}:${value}`)
    } else if (
      name === 'background' ||
      name === 'background-color' ||
      name === 'color'
    ) {
      const brightness = tone(value)
      if (brightness)
        kept.push(`${name === 'color' ? 'ink' : 'fill'}:${brightness}`)
    } else if (/^border(?:-(?:top|right|bottom|left))?$/.test(name)) {
      const border =
        /^(\d+(?:\.\d+)?px)\s+(solid|dashed|dotted|double)(?:\s+.*)?$/.exec(
          value
        )
      if (border && Number.parseFloat(border[1]!) <= 40)
        kept.push(`${name}:${border[1]} ${border[2]}`)
    }
  }
  return kept.join(';')
}

/**
 * Preserve the end of a deep product section before the prompt's raw-HTML
 * excerpt is shortened. Copy length replaces copy; media boxes replace media.
 * Every anchor retains its position even when display sanitization removed href.
 */
export function referenceSectionBlueprint(
  html: string
): ReferenceSectionBlueprint {
  const document = parseFragment(html)
  const metrics = { columns: 1, images: 0, headings: 0, links: 0, words: 0 }
  const parts: string[] = []
  // Utility controls stay in the map, but cannot make a footer a product row.
  const contentKinds = new WeakMap<T.Node, number>()
  const contentKind = (node: T.Node, depth = 0): number => {
    const cached = contentKinds.get(node)
    if (cached !== undefined) return cached
    if (depth > maxDepth) return 2
    let kind = 0
    if (node.nodeName === '#text') {
      const text = (node as T.TextNode).value.replace(/\s+/g, ' ').trim()
      kind = !text ? 0 : utilityWords(text) ? 1 : 2
    } else if (
      'tagName' in node &&
      (skipped.has(node.tagName) || hiddenElement(node))
    )
      kind = 0
    else if ('tagName' in node && node.tagName === 'img')
      kind = utilityImage(node) ? 1 : 2
    else if ('childNodes' in node)
      for (const child of node.childNodes)
        kind = Math.max(kind, contentKind(child, depth + 1))
    contentKinds.set(node, kind)
    return kind
  }
  let used = 0
  let truncated = false
  const append = (part: string) => {
    if (used + part.length > maxLayoutChars) {
      truncated = true
      return
    }
    if (truncated) return
    parts.push(part)
    used += part.length
  }
  const walk = (node: T.ParentNode, depth: number) => {
    if (depth > maxDepth) {
      truncated = true
      return
    }
    for (const child of node.childNodes) {
      if (child.nodeName === '#text') {
        const text = (child as T.TextNode).value.replace(/\s+/g, ' ').trim()
        if (!text) continue
        const words = text.split(' ').length
        metrics.words += words
        append(`[copy ${words}w/${text.length}c]`)
        continue
      }
      if (!('tagName' in child)) continue
      const el = child as T.Element
      const style = attr(el, 'style')
      if (skipped.has(el.tagName) || hiddenElement(el)) continue
      const descendants = elements(el).filter((c) => !skipped.has(c.tagName))
      if (el.tagName === 'tr' && contentKind(el) === 2)
        metrics.columns = Math.max(
          metrics.columns,
          descendants.filter((c) => c.tagName === 'td' || c.tagName === 'th')
            .length
        )
      const inlineColumns =
        contentKind(el) === 2
          ? descendants.filter((c) =>
              /display\s*:\s*inline-block|float\s*:\s*(?:left|right)/i.test(
                attr(c, 'style')
              )
            ).length
          : 0
      if (inlineColumns > 1)
        metrics.columns = Math.max(metrics.columns, inlineColumns)
      const utility = utilityImage(el)
      if (el.tagName === 'img' && !utility) metrics.images++
      if (/^h[1-6]$/.test(el.tagName)) metrics.headings++
      if (el.tagName === 'a') metrics.links++
      const keep = layoutTags.has(el.tagName)
      if (keep) {
        const attributes: string[] = []
        if (utility) attributes.push('role="utility-icon"')
        for (const name of [
          'width',
          'height',
          'cellpadding',
          'cellspacing',
          'colspan',
          'rowspan'
        ]) {
          const value = attr(el, name).trim().toLowerCase()
          if (
            dimensions.test(value) &&
            value !== 'auto' &&
            Number.parseFloat(value) <= 20000
          )
            attributes.push(`${name}="${value}"`)
        }
        const align = attr(el, 'align').toLowerCase()
        if (/^(?:left|center|right)$/.test(align))
          attributes.push(`align="${align}"`)
        const bg = tone(attr(el, 'bgcolor').toLowerCase())
        if (bg) attributes.push(`fill="${bg}"`)
        const geometry = geometryStyle(style)
        if (geometry) attributes.push(`layout="${geometry}"`)
        append(
          `<${el.tagName}${attributes.length ? ' ' + attributes.join(' ') : ''}>`
        )
      }
      walk(el, depth + 1)
      if (keep && !['img', 'br', 'hr'].includes(el.tagName))
        append(`</${el.tagName}>`)
    }
  }
  walk(document, 0)
  return {
    version: 'html-structure-v1',
    layout: parts.join(''),
    metrics,
    truncated
  }
}
