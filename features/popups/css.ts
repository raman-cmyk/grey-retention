import type { ColorSlot } from './slots'
import { normalHex } from './slots'
import type { Issue } from './issues'

/**
 * POP-001: the CSS half of the template compiler. A small, strict reader
 * for uploaded CSS: it keeps style rules, `@media`, `@supports`,
 * `@container`, `@keyframes`, `@property` and `@font-face` (https fonts),
 * refuses what could load or run anything (`@import`, `expression()`,
 * `javascript:`, bindings, non-https `url()`), and rewrites selectors so
 * the template can only style its own popup:
 *
 * - every selector is scoped to the popup root (`.gros-root …`);
 * - `:root`, `html` and `body` become the popup root itself, so the
 *   sample's `:root:has(.mc-s3:target) .mc-next` styles GROS's own next
 *   button and never a storefront page;
 * - `:target` becomes the `.gros-on` class the reviewed runtime sets, so
 *   hash links never navigate a storefront (see `./compile`);
 * - colour literals the schema maps to a brand slot become CSS variables,
 *   with the original as the fallback, including `rgba()` tints of them.
 */

export type ColorMap = ReadonlyMap<string, ColorSlot>

export const colorVar = (slot: ColorSlot) =>
  `--gp-${slot.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`

type Rule =
  | { kind: 'style'; selector: string; body: string }
  | { kind: 'at'; name: string; prelude: string; block: string | null }

/** Splits CSS into top-level rules, honouring strings and comments. */
function splitRules(css: string, issues: Issue[]): Rule[] {
  const rules: Rule[] = []
  let i = 0
  const n = css.length
  while (i < n) {
    // Skip whitespace and comments.
    while (i < n) {
      if (/\s/.test(css[i]!)) i++
      else if (css.startsWith('/*', i)) {
        const end = css.indexOf('*/', i + 2)
        i = end < 0 ? n : end + 2
      } else break
    }
    if (i >= n) break
    let head = ''
    let quote: string | null = null
    let depth = 0
    let start = i
    // Read the prelude up to `{` or `;` at depth 0.
    while (i < n) {
      const c = css[i]!
      if (quote) {
        if (c === '\\') i++
        else if (c === quote) quote = null
      } else if (c === '"' || c === "'") quote = c
      else if (css.startsWith('/*', i)) {
        const end = css.indexOf('*/', i + 2)
        head += css.slice(start, i)
        i = end < 0 ? n : end + 2
        start = i
        continue
      } else if (c === '(') depth++
      else if (c === ')') depth = Math.max(0, depth - 1)
      else if ((c === '{' || c === ';') && depth === 0) break
      i++
    }
    head += css.slice(start, i)
    head = head.trim()
    if (i >= n) {
      if (head)
        issues.push(issue('warning', `Ignored unfinished CSS: ${short(head)}`))
      break
    }
    if (css[i] === ';') {
      i++
      if (head.startsWith('@')) {
        const [name, ...rest] = head.slice(1).split(/\s+/)
        rules.push({
          kind: 'at',
          name: (name ?? '').toLowerCase(),
          prelude: rest.join(' '),
          block: null
        })
      } else if (head)
        issues.push(issue('warning', `Ignored stray CSS: ${short(head)}`))
      continue
    }
    // Read the block, matching braces.
    i++
    const bodyStart = i
    let level = 1
    quote = null
    while (i < n && level > 0) {
      const c = css[i]!
      if (quote) {
        if (c === '\\') i++
        else if (c === quote) quote = null
      } else if (c === '"' || c === "'") quote = c
      else if (css.startsWith('/*', i)) {
        const end = css.indexOf('*/', i + 2)
        i = end < 0 ? n : end + 2
        continue
      } else if (c === '{') level++
      else if (c === '}') level--
      i++
    }
    const body = css.slice(bodyStart, level === 0 ? i - 1 : i)
    if (level !== 0)
      issues.push(
        issue(
          'warning',
          `A CSS block is missing its closing brace: ${short(head)}`
        )
      )
    if (head.startsWith('@')) {
      const m = /^@([\w-]+)\s*([\s\S]*)$/.exec(head)
      rules.push({
        kind: 'at',
        name: (m?.[1] ?? '').toLowerCase(),
        prelude: (m?.[2] ?? '').trim(),
        block: body
      })
    } else rules.push({ kind: 'style', selector: head, body })
  }
  return rules
}

const issue = (severity: Issue['severity'], message: string): Issue => ({
  severity,
  message
})
const short = (s: string) => (s.length > 60 ? `${s.slice(0, 57)}…` : s)

/** Splits on a separator at depth 0, outside strings. */
export function splitTop(text: string, sep: string): string[] {
  const out: string[] = []
  let depth = 0
  let quote: string | null = null
  let start = 0
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!
    if (quote) {
      if (c === '\\') i++
      else if (c === quote) quote = null
    } else if (c === '"' || c === "'") quote = c
    else if (c === '(' || c === '[') depth++
    else if (c === ')' || c === ']') depth = Math.max(0, depth - 1)
    else if (c === sep && depth === 0) {
      out.push(text.slice(start, i))
      start = i + 1
    }
  }
  out.push(text.slice(start))
  return out
}

const blockedValue =
  /expression\s*\(|javascript:|vbscript:|-moz-binding|behavior\s*:|@import|<\/?style|<\/?script/i
const urlPattern = /url\(\s*(['"]?)([^'")]*)\1\s*\)/gi
const allowedData = /^data:image\/(png|jpeg|gif|webp);base64,[a-z0-9+/=]+$/i
const property = /^(--[\w-]{1,60}|-?[a-z][a-z-]{0,60})$/i

/** True when every `url()` in a value is https or an inline picture. */
function urlsOk(value: string) {
  urlPattern.lastIndex = 0
  let m: RegExpExecArray | null
  let count = 0
  while ((m = urlPattern.exec(value))) {
    count++
    const target = m[2]!.trim()
    if (allowedData.test(target)) continue
    try {
      const u = new URL(target)
      if (u.protocol !== 'https:' || u.username || /["'\s<>\\]/.test(target))
        return false
    } catch {
      return false
    }
  }
  // A `url(` the pattern could not read is refused.
  return (value.match(/url\(/gi)?.length ?? 0) === count
}

const hexLiteral = /#([0-9a-f]{6}|[0-9a-f]{3})\b/gi
const rgbLiteral =
  /rgba?\(\s*(\d{1,3})\s*,?\s*(\d{1,3})\s*,?\s*(\d{1,3})\s*(?:[,/]\s*([\d.]+%?)\s*)?\)/gi

const toHex = (r: number, g: number, b: number) =>
  `#${[r, g, b].map((v) => Math.min(255, v).toString(16).padStart(2, '0')).join('')}`

/** Every colour literal in a value (normalised hex), for the admin's map. */
export function colorsIn(value: string): string[] {
  const out: string[] = []
  for (const m of value.matchAll(hexLiteral)) {
    const h = normalHex(m[0])
    if (h) out.push(h)
  }
  for (const m of value.matchAll(rgbLiteral))
    out.push(toHex(Number(m[1]), Number(m[2]), Number(m[3])))
  return out
}

/** Replaces mapped colour literals with the slot's variable. */
export function mapColors(value: string, colors: ColorMap): string {
  if (colors.size === 0) return value
  let out = value.replace(hexLiteral, (lit) => {
    const slot = colors.get(normalHex(lit) ?? '')
    return slot ? `var(${colorVar(slot)}, ${lit})` : lit
  })
  out = out.replace(rgbLiteral, (lit, r, g, b, a) => {
    const slot = colors.get(toHex(Number(r), Number(g), Number(b)))
    if (!slot) return lit
    if (a === undefined) return `var(${colorVar(slot)}, ${lit})`
    const pct = a.endsWith('%')
      ? Number.parseFloat(a)
      : Math.round(Number.parseFloat(a) * 1000) / 10
    return `color-mix(in srgb, var(${colorVar(slot)}) ${pct}%, transparent)`
  })
  return out
}

/**
 * Cleans one declaration list. Returns the safe declarations; anything
 * refused is reported once per kind.
 */
export function cleanDeclarations(
  body: string,
  colors: ColorMap,
  issues: Issue[],
  where: string
): string {
  const out: string[] = []
  for (const raw of splitTop(body, ';')) {
    const decl = raw.trim()
    if (!decl) continue
    const colon = decl.indexOf(':')
    if (colon < 1) {
      issues.push(
        issue(
          'warning',
          `Ignored "${short(decl)}" in ${where}: not a CSS declaration`
        )
      )
      continue
    }
    const prop = decl.slice(0, colon).trim()
    let value = decl.slice(colon + 1).trim()
    if (!property.test(prop)) {
      issues.push(
        issue('warning', `Ignored the property "${short(prop)}" in ${where}`)
      )
      continue
    }
    if (blockedValue.test(value) || /^(behavior|-moz-binding)$/i.test(prop)) {
      issues.push(
        issue(
          'error',
          `Blocked "${short(decl)}" in ${where}: it could run code`
        )
      )
      continue
    }
    if (!urlsOk(value)) {
      issues.push(
        issue(
          'warning',
          `Removed "${short(decl)}" in ${where}: pictures and fonts must load from https`
        )
      )
      continue
    }
    if (value.includes('\\') && !/^content$/i.test(prop)) {
      issues.push(
        issue(
          'warning',
          `Removed "${short(decl)}" in ${where}: escaped characters are not supported here`
        )
      )
      continue
    }
    if (/[<>{}]/.test(value.replace(/"[^"]*"|'[^']*'/g, ''))) {
      issues.push(
        issue(
          'warning',
          `Removed "${short(decl)}" in ${where}: unexpected characters`
        )
      )
      continue
    }
    value = mapColors(value, colors)
    out.push(`${prop}: ${value}`)
  }
  return out.join('; ')
}

const scope = '.gros-root'

/** Scopes one selector list to the popup root and replaces `:target`. */
export function scopeSelector(
  selector: string,
  issues: Issue[]
): string | null {
  if (/[{}<@;]/.test(selector) || selector.includes('\\')) {
    issues.push(issue('warning', `Ignored the selector "${short(selector)}"`))
    return null
  }
  const parts = splitTop(selector, ',').map((part) => {
    let s = part.trim()
    if (!s) return ''
    s = s.replace(/:target\b/g, '.gros-on')
    // :root, html and body all mean the popup root.
    s = s.replace(
      /(^|[\s>+~(,])(?::root|html|body)(?=$|[\s.:#[>+~)])/g,
      `$1${scope}`
    )
    s = s.replace(/^:root/, scope)
    // `html body .x` names the root twice: keep it once.
    s = s.replace(/\.gros-root(?:\s*[>+~]?\s*\.gros-root(?![\w-]))+/g, scope)
    if (/^\.gros-root(?![\w-])/.test(s)) return s
    return `${scope} ${s}`
  })
  const kept = [...new Set(parts.filter(Boolean))]
  return kept.length ? kept.join(', ') : null
}

export type CssResult = {
  css: string
  /** Distinct colour literals with how often each appears. */
  colors: { literal: string; count: number }[]
  /** Class names the CSS styles (for the admin's mapping). */
  classes: string[]
}

/** Compiles uploaded CSS. */
export function compileCss(
  source: string,
  colors: ColorMap,
  issues: Issue[]
): CssResult {
  const found = new Map<string, number>()
  for (const c of colorsIn(source.replace(/\/\*[\s\S]*?\*\//g, '')))
    found.set(c, (found.get(c) ?? 0) + 1)
  const classes = new Set<string>()
  for (const m of source.matchAll(/\.(-?[_a-zA-Z][\w-]*)/g)) classes.add(m[1]!)
  const css = compileRules(splitRules(source, issues), colors, issues, 0)
  return {
    css,
    colors: [...found]
      .map(([literal, count]) => ({ literal, count }))
      .sort((a, b) => b.count - a.count),
    classes: [...classes].filter((c) => !/^\d/.test(c)).sort()
  }
}

function compileRules(
  rules: Rule[],
  colors: ColorMap,
  issues: Issue[],
  depth: number
): string {
  const out: string[] = []
  for (const r of rules) {
    if (r.kind === 'style') {
      const sel = scopeSelector(r.selector, issues)
      if (!sel) continue
      const body = cleanDeclarations(r.body, colors, issues, short(r.selector))
      if (body) out.push(`${sel} { ${body} }`)
      continue
    }
    const name = r.name
    if (name === 'import') {
      issues.push(
        issue('error', '@import is not allowed: put all CSS in the template')
      )
      continue
    }
    if (['charset', 'namespace', 'page'].includes(name) || r.block === null) {
      issues.push(issue('warning', `Ignored @${name}`))
      continue
    }
    if (/[{}<>;\\]/.test(r.prelude)) {
      issues.push(
        issue('warning', `Ignored @${name} with an unexpected condition`)
      )
      continue
    }
    if (['media', 'supports', 'container', 'layer'].includes(name)) {
      if (depth > 3) {
        issues.push(issue('warning', `Ignored @${name} nested too deeply`))
        continue
      }
      const inner = compileRules(
        splitRules(r.block, issues),
        colors,
        issues,
        depth + 1
      )
      if (inner) out.push(`@${name} ${r.prelude} { ${inner} }`)
      continue
    }
    if (name === 'keyframes' || name === '-webkit-keyframes') {
      if (!/^[\w-]{1,60}$/.test(r.prelude)) {
        issues.push(
          issue(
            'warning',
            `Ignored @keyframes with the name "${short(r.prelude)}"`
          )
        )
        continue
      }
      const frames: string[] = []
      for (const f of splitRules(r.block, issues)) {
        if (f.kind !== 'style' || !/^[\d.%,\sfromto]+$/i.test(f.selector))
          continue
        frames.push(
          `${f.selector} { ${cleanDeclarations(f.body, colors, issues, `@keyframes ${r.prelude}`)} }`
        )
      }
      out.push(`@keyframes ${r.prelude} { ${frames.join(' ')} }`)
      continue
    }
    if (name === 'property') {
      if (!/^--[\w-]{1,60}$/.test(r.prelude)) continue
      out.push(
        `@property ${r.prelude} { ${cleanDeclarations(r.block, colors, issues, `@property ${r.prelude}`)} }`
      )
      continue
    }
    if (name === 'font-face') {
      const body = cleanDeclarations(r.block, colors, issues, '@font-face')
      if (body) out.push(`@font-face { ${body} }`)
      continue
    }
    issues.push(issue('warning', `@${name} is not supported and was ignored`))
  }
  return out.join('\n')
}
