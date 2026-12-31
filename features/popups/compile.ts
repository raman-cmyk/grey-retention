import { parseFragment, type DefaultTreeAdapterTypes as T } from 'parse5'
import { cleanDeclarations, colorsIn, compileCss, type ColorMap } from './css'
import { parseQuestions } from './content'
import { escapeAttr, escapeText } from './escape'
import type { Issue } from './issues'
import {
  cleanText,
  colorSlots,
  normalHex,
  safeImageUrl,
  textLimits,
  textSlots,
  type ColorSlot,
  type ImageSlot,
  type TextSlot
} from './slots'

/**
 * POP-001: the template compiler. It turns an admin's raw HTML and CSS
 * (as pasted or uploaded) into a validated, namespaced template that is
 * safe to show inside GROS's sandboxed popup frame, and explains every
 * change it made. The original source is always kept beside its output.
 *
 * HTML: an allow-list of layout elements and attributes, written out by
 * this module itself (never the input's own text). Scripts, event
 * handlers, forms, frames, `javascript:` links and the like are errors;
 * other unsupported markup is dropped with a warning. Ids are prefixed
 * (`t-…`) so they cannot collide with the shell's.
 *
 * Interaction: v1 runs no uploaded JavaScript. A layout whose links point
 * at elements inside it (`<a href="#x">`, the CSS `:target` pattern of
 * the nine-card game) becomes the reviewed "reveal" interaction: each
 * card that holds such links is a choice, the n-th link of a card is the
 * n-th pick, and the runtime adds `.gros-on` to the n-th target when the
 * card is chosen (instead of navigating to a hash). The CSS compiler
 * turns `:target` into `.gros-on`, so the layout's look is unchanged.
 *
 * Text and colours: the schema (`TemplateSchema`) maps CSS colour literals
 * and class names onto brand slots; `data-gros-slot="heading"` on an
 * element maps it inline. Mapped text becomes a `{{gros:slot}}` marker the
 * renderer fills with escaped brand text.
 */

export const COMPILER_VERSION = 2

export type Interaction =
  | { kind: 'none' }
  | {
      kind: 'reveal'
      /** Picks a visitor makes (the sample: 3). */
      picks: number
      /** Cards to choose from (the sample: 9). */
      cards: number
      /** A class the template styles for its "next" control (`mc-next`). */
      nextClass: string | null
    }

export type TemplateSchema = {
  colors: { literal: string; slot: ColorSlot }[]
  texts: { className: string; slot: TextSlot }[]
  /** Optional: the class the CSS gives the control after the reveal. */
  nextClass: string | null
  images?: { className: string; slot: ImageSlot }[]
  /** Infer the headline and pictures for newly uploaded templates. */
  autoBrand?: boolean
  /** POP-SPLIT-001: photo on one half, one page per question (`./split`). */
  layout?: 'split'
  /** The style's own words, until the owner writes his (`copySlots`). */
  copy?: TemplateCopy
} & SplitStyleOptions

/** POP-LIB-050: what a split style may ask of the reviewed runtime. */
export type SplitStyleOptions = {
  /**
   * Rub the cover off, keep a finger on it, tap it several times (`taps`),
   * or pick the cards in the right order (`order`); otherwise one tap plays.
   */
  play?: (typeof playKinds)[number]
  /** `tap`: how many taps fill it. */
  taps?: number
  /** `order`: the cards (from 1) in the order that solves it. */
  order?: number[]
  /** How long the game's own movement takes before the reward page opens. */
  playMs?: number
  /** How the answers are drawn. */
  look?: (typeof questionLooks)[number]
  /** The offer stays a surprise until the email is in. */
  mystery?: true
  /** The style's own questions (a quiz), until the owner writes his. */
  questions?: { text: string; options: string[] }[]
}
export const playKinds = ['scratch', 'hold', 'tap', 'order'] as const
export const questionLooks = [
  'tiles',
  'versus',
  'levels',
  'chips',
  /** What was picked in one question is gone from the next. */
  'rank',
  /** The popup covers the whole page. */
  'full'
] as const

/** The words a style may bring; the brand and the offer fill the rest. */
export const copySlots = ['heading', 'body', 'nextLabel'] as const
export type TemplateCopy = Partial<Record<(typeof copySlots)[number], string>>

export type CompiledTemplate = {
  html: string
  css: string
  interaction: Interaction
  /** Text slots the layout itself shows (so the shell can skip them). */
  boundSlots: TextSlot[]
  boundImages?: ImageSlot[]
  layout?: 'split'
  copy?: TemplateCopy
  detected: {
    colors: { literal: string; count: number }[]
    classes: string[]
  }
} & SplitStyleOptions

export type CompileResult = { compiled: CompiledTemplate; issues: Issue[] }

const maxNodes = 3000
const maxDepth = 40

/** Elements kept as they are (with allowed attributes). */
const layout = new Set([
  'div',
  'span',
  'p',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'strong',
  'em',
  'b',
  'i',
  'u',
  's',
  'small',
  'br',
  'hr',
  'ul',
  'ol',
  'li',
  'section',
  'header',
  'footer',
  'figure',
  'figcaption',
  'blockquote',
  'sup',
  'sub',
  'mark',
  'img',
  'a',
  'button',
  'picture',
  'article',
  'aside',
  'main',
  'nav',
  'label',
  'time',
  'del',
  'ins',
  'abbr',
  'cite',
  'q',
  'code',
  'pre',
  'dl',
  'dt',
  'dd',
  'table',
  'thead',
  'tbody',
  'tr',
  'td',
  'th',
  'caption'
])
/** Elements that are errors: they could run code, load a page or post data. */
const forbidden = new Set([
  'script',
  'iframe',
  'frame',
  'frameset',
  'object',
  'embed',
  'applet',
  'base',
  'meta',
  'link',
  'form',
  'input',
  'textarea',
  'select',
  'option',
  'portal',
  'fencedframe'
])
const voidElements = new Set(['br', 'hr', 'img'])
const globalAttrs = new Set([
  'class',
  'id',
  'title',
  'role',
  'lang',
  'dir',
  'style',
  'hidden',
  'tabindex'
])
const elementAttrs: Record<string, Set<string>> = {
  img: new Set(['src', 'alt', 'width', 'height', 'loading', 'decoding']),
  a: new Set(['href']),
  td: new Set(['colspan', 'rowspan']),
  th: new Set(['colspan', 'rowspan', 'scope']),
  time: new Set(['datetime'])
}
const idPattern = /^[A-Za-z][\w-]{0,60}$/
const classPattern = /^-?[_A-Za-z][\w-]{0,60}$/
const marker = /\{\{\s*gros:/gi

type El = T.Element
const isElement = (n: T.ChildNode): n is El => 'tagName' in n
const isText = (n: T.ChildNode): n is T.TextNode => n.nodeName === '#text'
const attr = (el: El, name: string) =>
  el.attrs.find((a) => a.name === name)?.value

/** The schema an admin starts from: guesses from what the upload uses. */
export function suggestSchema(compiled: CompiledTemplate): TemplateSchema {
  const colors: TemplateSchema['colors'] = []
  const lum = (h: string) => {
    const [r, g, b] = [1, 3, 5].map((i) =>
      Number.parseInt(h.slice(i, i + 2), 16)
    )
    return (0.299 * r! + 0.587 * g! + 0.114 * b!) / 255
  }
  const sat = (h: string) => {
    const v = [1, 3, 5].map((i) => Number.parseInt(h.slice(i, i + 2), 16))
    return Math.max(...v) - Math.min(...v)
  }
  for (const { literal } of compiled.detected.colors) {
    let slot: ColorSlot | null = null
    if (sat(literal) > 40) slot = 'primary'
    else if (lum(literal) > 0.9) slot = 'onPrimary'
    else if (lum(literal) < 0.25) slot = 'text'
    else slot = 'muted'
    if (slot) {
      colors.push({ literal, slot })
    }
  }
  const texts: TemplateSchema['texts'] = []
  const has = (c: string) => compiled.detected.classes.includes(c)
  for (const c of compiled.detected.classes) {
    if (/(^|-)(pct|percent|value|amount)$/.test(c))
      texts.push({ className: c, slot: 'offerValue' })
    else if (/(^|-)(off|suffix)$/.test(c))
      texts.push({ className: c, slot: 'offerSuffix' })
    else if (/(^|-)(headline|heading|title)$/.test(c))
      texts.push({ className: c, slot: 'heading' })
    else if (/(^|-)(description|intro|subtitle)$/.test(c))
      texts.push({ className: c, slot: 'body' })
  }
  const nextClass =
    compiled.detected.classes.find((c) => /(^|-)next$/.test(c) && has(c)) ??
    null
  const images: NonNullable<TemplateSchema['images']> = []
  for (const c of compiled.detected.classes) {
    if (/(^|-)logo$/.test(c)) images.push({ className: c, slot: 'logo' })
    else if (/(^|-)(photo|image|hero)$/.test(c))
      images.push({ className: c, slot: 'image' })
  }
  return {
    colors,
    texts,
    nextClass,
    autoBrand: true,
    ...(images.length ? { images } : {})
  }
}

/** Plain words only: they are escaped again when the popup is drawn. */
function parseCopy(input: unknown): TemplateCopy | null {
  const o = (input && typeof input === 'object' ? input : {}) as Record<
    string,
    unknown
  >
  const copy: TemplateCopy = {}
  for (const slot of copySlots) {
    const words = o[slot]
    if (typeof words !== 'string') continue
    const clean = cleanText(words, textLimits[slot])
    if (clean) copy[slot] = clean
  }
  return Object.keys(copy).length ? copy : null
}

function parseSplitOptions(o: Record<string, unknown>): SplitStyleOptions {
  if (o.layout !== 'split') return {}
  const { questions } = parseQuestions(o.questions)
  const ms = Number(o.playMs)
  const taps = Number(o.taps)
  const order = Array.isArray(o.order) ? o.order.map(Number) : []
  return {
    ...(playKinds.includes(o.play as never)
      ? { play: o.play as SplitStyleOptions['play'] }
      : {}),
    ...(o.play === 'tap' && Number.isFinite(taps)
      ? { taps: Math.round(Math.min(20, Math.max(2, taps))) }
      : {}),
    // Every card once, or the order is no order at all.
    ...(o.play === 'order' &&
    order.length > 1 &&
    order.length <= 9 &&
    [...order].sort((a, b) => a - b).every((n, i) => n === i + 1)
      ? { order }
      : {}),
    ...(Number.isFinite(ms) && ms > 0
      ? { playMs: Math.round(Math.min(5000, Math.max(300, ms))) }
      : {}),
    ...(questionLooks.includes(o.look as never)
      ? { look: o.look as SplitStyleOptions['look'] }
      : {}),
    ...(o.mystery === true ? { mystery: true as const } : {}),
    ...(questions.length ? { questions } : {})
  }
}

const splitOptions = (s: SplitStyleOptions): SplitStyleOptions => ({
  ...(s.play ? { play: s.play } : {}),
  ...(s.taps ? { taps: s.taps } : {}),
  ...(s.order ? { order: s.order } : {}),
  ...(s.playMs ? { playMs: s.playMs } : {}),
  ...(s.look ? { look: s.look } : {}),
  ...(s.mystery ? { mystery: s.mystery } : {}),
  ...(s.questions ? { questions: s.questions } : {})
})

/** Reads and checks a schema an admin edited (unknown parts dropped). */
export function parseSchema(input: unknown): TemplateSchema {
  const o = (input && typeof input === 'object' ? input : {}) as Record<
    string,
    unknown
  >
  const colors: TemplateSchema['colors'] = []
  const seen = new Set<string>()
  for (const c of Array.isArray(o.colors) ? o.colors : []) {
    const literal = normalHex(
      String((c as { literal?: unknown })?.literal ?? '')
    )
    const slot = String((c as { slot?: unknown })?.slot ?? '') as ColorSlot
    if (
      literal &&
      (colorSlots as readonly string[]).includes(slot) &&
      !seen.has(literal)
    ) {
      seen.add(literal)
      colors.push({ literal, slot })
    }
  }
  const texts: TemplateSchema['texts'] = []
  for (const t of Array.isArray(o.texts) ? o.texts : []) {
    const className = String(
      (t as { className?: unknown })?.className ?? ''
    ).replace(/^\./, '')
    const slot = String((t as { slot?: unknown })?.slot ?? '') as TextSlot
    if (
      classPattern.test(className) &&
      (textSlots as readonly string[]).includes(slot)
    )
      texts.push({ className, slot })
  }
  const copy = parseCopy(o.copy)
  const next =
    typeof o.nextClass === 'string' ? o.nextClass.replace(/^\./, '') : ''
  return {
    colors: colors.slice(0, 20),
    texts: texts.slice(0, 30),
    nextClass: classPattern.test(next) ? next : null,
    ...(o.autoBrand === true ? { autoBrand: true } : {}),
    ...(o.layout === 'split' ? { layout: 'split' as const } : {}),
    ...(copy ? { copy } : {}),
    ...parseSplitOptions(o),
    ...(Array.isArray(o.images)
      ? {
          images: o.images
            .flatMap((raw) => {
              const value = raw as {
                className?: unknown
                slot?: unknown
              } | null
              const className = String(value?.className ?? '').replace(
                /^\./,
                ''
              )
              return classPattern.test(className) &&
                (value?.slot === 'logo' || value?.slot === 'image')
                ? [{ className, slot: value.slot as ImageSlot }]
                : []
            })
            .slice(0, 20)
        }
      : {})
  }
}

/** Compiles an upload with its schema. Pure and deterministic. */
export function compileTemplate(input: {
  html: string
  css: string
  schema?: TemplateSchema
  /** Reference previews retain the uploaded words and pictures. */
  reference?: boolean
}): CompileResult {
  const issues: Issue[] = []
  const schema = input.schema ?? { colors: [], texts: [], nextClass: null }
  const colorMap: ColorMap = new Map(
    schema.colors.map((c) => [c.literal, c.slot])
  )
  const textByClass = new Map(schema.texts.map((t) => [t.className, t.slot]))
  const imageByClass = new Map(
    (schema.images ?? []).map((t) => [t.className, t.slot])
  )
  let css = input.css
  const html = input.html

  if (html.length > 200_000)
    issues.push({
      severity: 'error',
      message: 'The HTML is longer than 200,000 characters'
    })
  if (css.length > 200_000)
    issues.push({
      severity: 'error',
      message: 'The CSS is longer than 200,000 characters'
    })
  if (/<\s*(html|head|body)[\s>]/i.test(html))
    issues.push({
      severity: 'note',
      message: 'Only the inside of <body> is used; the page wrapper was removed'
    })

  const root = parseFragment(html.slice(0, 200_000)) as T.DocumentFragment
  const ids = new Set<string>()
  let count = 0
  const walkIds = (nodes: T.ChildNode[]) => {
    for (const n of nodes) {
      if (!isElement(n)) continue
      const id = attr(n, 'id')
      if (id && idPattern.test(id)) ids.add(id)
      walkIds(n.childNodes)
    }
  }
  walkIds(root.childNodes)

  // Links to elements inside the layout: the reveal interaction.
  const links: { link: El; target: string }[] = []
  const parents = new Map<El, El | null>()
  const index = (nodes: T.ChildNode[], parent: El | null) => {
    for (const n of nodes) {
      if (!isElement(n)) continue
      parents.set(n, parent)
      const href = attr(n, 'href')
      if (n.tagName === 'a' && href?.startsWith('#') && ids.has(href.slice(1)))
        links.push({ link: n, target: href.slice(1) })
      index(n.childNodes, n)
    }
  }
  index(root.childNodes, null)
  const byId = new Map<string, El>()
  for (const el of parents.keys()) {
    const id = attr(el, 'id')
    if (id && !byId.has(id)) byId.set(id, el)
  }
  const ancestors = (el: El) => {
    const out: El[] = []
    let p = parents.get(el) ?? null
    while (p) {
      out.push(p)
      p = parents.get(p) ?? null
    }
    return out
  }
  const cardOf = new Map<El, El[]>() // card -> its links, in order
  for (const { link, target } of links) {
    const t = byId.get(target)
    if (!t) continue
    const tAnc = new Set(ancestors(t))
    const card = ancestors(link).find((a) => tAnc.has(a))
    if (!card) continue
    const list = cardOf.get(card) ?? []
    list.push(link)
    cardOf.set(card, list)
  }
  const stepOf = new Map<El, number>()
  const cardIndex = new Map<El, number>()
  let interaction: Interaction = { kind: 'none' }
  if (cardOf.size > 0) {
    const sizes = new Set([...cardOf.values()].map((l) => l.length))
    // A split style may be one thing to play: a wheel, a scratch panel.
    if (
      sizes.size === 1 &&
      cardOf.size >= (schema.layout === 'split' ? 1 : 2)
    ) {
      const picks = [...sizes][0]!
      let i = 0
      for (const [card, list] of cardOf) {
        cardIndex.set(card, i++)
        list.forEach((l, step) => stepOf.set(l, step))
      }
      if (picks > cardOf.size) {
        issues.push({
          severity: 'warning',
          message: `The layout asks for ${picks} picks but has only ${cardOf.size} cards`
        })
      } else if (
        schema.order &&
        (schema.order.length !== picks || picks !== cardOf.size)
      ) {
        issues.push({
          severity: 'warning',
          message: `The order names ${schema.order.length} cards, but the layout has ${cardOf.size} cards and ${picks} picks`
        })
      } else {
        interaction = {
          kind: 'reveal',
          picks,
          cards: cardOf.size,
          nextClass: schema.nextClass
        }
        issues.push({
          severity: 'note',
          message: `Hash links became the reviewed card runtime: ${cardOf.size} cards, ${picks} picks. Links no longer change the page address.`
        })
      }
    } else {
      issues.push({
        severity: 'warning',
        message:
          'Some cards have a different number of links, so the card game was not enabled; the links were removed'
      })
    }
  }

  const bound = new Set<TextSlot>()
  const boundImages = new Set<ImageSlot>()
  const inlineColors: string[] = []
  const htmlClasses = new Set<string>()
  const dropped = new Map<string, number>()
  const drop = (what: string) => dropped.set(what, (dropped.get(what) ?? 0) + 1)
  const errorOnce = new Set<string>()
  const error = (message: string) => {
    if (errorOnce.has(message)) return
    errorOnce.add(message)
    issues.push({ severity: 'error', message })
  }
  const movedStyles: string[] = []

  const write = (nodes: T.ChildNode[], depth: number): string => {
    let out = ''
    for (const n of nodes) {
      if (++count > maxNodes) {
        error(`The layout has more than ${maxNodes} parts`)
        return out
      }
      if (isText(n)) {
        out += escapeText(n.value.replace(marker, '{ {gros:'))
        continue
      }
      if (!isElement(n)) continue
      const tag = n.tagName
      if (depth > maxDepth) {
        error(`The layout is nested more than ${maxDepth} levels deep`)
        continue
      }
      if (forbidden.has(tag)) {
        error(
          tag === 'script'
            ? 'Scripts are not supported. Remove the <script>: interactions come from GROS’s reviewed runtime'
            : tag === 'form' ||
                tag === 'input' ||
                tag === 'textarea' ||
                tag === 'select' ||
                tag === 'option'
              ? `<${tag}> is not supported: GROS adds the signup form itself, so remove it`
              : `<${tag}> is not allowed in a popup template`
        )
        continue
      }
      if (tag === 'style') {
        const text = n.childNodes
          .filter(isText)
          .map((t) => t.value)
          .join('')
        movedStyles.push(text)
        issues.push({
          severity: 'note',
          message: 'A <style> element was moved into the CSS'
        })
        continue
      }
      if (!layout.has(tag)) {
        drop(`<${tag}>`)
        // Keep the words of an unknown element, never its markup.
        out += write(n.childNodes, depth + 1)
        continue
      }
      const attrs: string[] = []
      const allowed = elementAttrs[tag]
      let textSlot: TextSlot | null = null
      let imageSlot: ImageSlot | null = null
      const classes: string[] = []
      for (const a of n.attrs) {
        const name = a.name.toLowerCase()
        const value = a.value
        if (name.startsWith('on')) {
          error(
            'Event handlers (onclick, onload, …) are not allowed: remove them'
          )
          continue
        }
        if (/^\s*(javascript|vbscript|data):/i.test(value) && name !== 'src') {
          error(
            `The ${name} attribute uses a blocked address (javascript:, data:)`
          )
          continue
        }
        if (name === 'data-gros-slot') {
          if (input.reference) continue
          if (tag === 'img' && (value === 'logo' || value === 'image'))
            imageSlot = value
          else if ((textSlots as readonly string[]).includes(value))
            textSlot = value as TextSlot
          else drop(`data-gros-slot="${value}"`)
          continue
        }
        if (name === 'class') {
          for (const c of value.split(/\s+/).filter(Boolean)) {
            if (!classPattern.test(c)) drop(`class "${c}"`)
            else if (c.startsWith('gros-'))
              drop(`class "${c}" (reserved for GROS)`)
            else classes.push(c)
          }
          continue
        }
        if (name === 'id') {
          if (idPattern.test(value)) attrs.push(`id="t-${escapeAttr(value)}"`)
          else drop('an id with unsupported characters')
          continue
        }
        if (name === 'href') {
          if (stepOf.has(n)) continue
          if (/^\s*javascript:/i.test(value))
            error('A javascript: link is not allowed')
          else drop('link addresses (use the call-to-action instead)')
          continue
        }
        if (name === 'src') {
          const ok =
            safeImageUrl(value) ??
            (/^data:image\/(png|jpeg|gif|webp);base64,[a-z0-9+/=]+$/i.test(
              value
            )
              ? value
              : null)
          if (ok) attrs.push(`src="${escapeAttr(ok)}"`)
          else drop('a picture that does not load over https')
          continue
        }
        if (name === 'style') {
          inlineColors.push(...colorsIn(value))
          const clean = cleanDeclarations(
            value,
            colorMap,
            issues,
            `the style of a <${tag}>`
          )
          if (clean) attrs.push(`style="${escapeAttr(clean)}"`)
          continue
        }
        if (name === 'tabindex') {
          if (/^-?\d{1,2}$/.test(value))
            attrs.push(`tabindex="${Math.max(-1, Math.min(0, Number(value)))}"`)
          continue
        }
        if (name.startsWith('aria-') && /^aria-[a-z]{2,30}$/.test(name)) {
          attrs.push(`${name}="${escapeAttr(value)}"`)
          continue
        }
        if (
          name.startsWith('data-') &&
          /^data-[a-z][a-z0-9-]{0,40}$/.test(name) &&
          !name.startsWith('data-gros')
        ) {
          attrs.push(`${name}="${escapeAttr(value.slice(0, 200))}"`)
          continue
        }
        if (globalAttrs.has(name) || allowed?.has(name)) {
          attrs.push(`${name}="${escapeAttr(value.slice(0, 300))}"`)
          continue
        }
        drop(`the ${name} attribute`)
      }
      for (const c of classes) htmlClasses.add(c)
      if (!input.reference) {
        if (!textSlot)
          for (const c of classes) textSlot ??= textByClass.get(c) ?? null
        if (tag === 'img' && !imageSlot)
          for (const c of classes) imageSlot ??= imageByClass.get(c) ?? null
      }
      if (schema.autoBrand && !input.reference) {
        if (
          !textSlot &&
          !bound.has('heading') &&
          (tag === 'h1' || tag === 'h2')
        )
          textSlot = 'heading'
        if (
          !textSlot &&
          !bound.has('body') &&
          tag === 'p' &&
          interaction.kind === 'none'
        )
          textSlot = 'body'
        if (tag === 'img' && !imageSlot)
          imageSlot = /logo/i.test(
            classes.join(' ') + ' ' + (attr(n, 'alt') ?? '')
          )
            ? 'logo'
            : 'image'
      }
      if (imageSlot) {
        boundImages.add(imageSlot)
        for (let i = attrs.length - 1; i >= 0; i--)
          if (/^(src|alt)=/.test(attrs[i]!)) attrs.splice(i, 1)
        attrs.push(
          `src="{{gros:${imageSlot}}}"`,
          `alt=""`,
          `data-gros-image="${imageSlot}"`
        )
      }
      if (textSlot && (textSlot === 'heading' || textSlot === 'body'))
        attrs.push(`data-gros-bound="${textSlot}"`)
      if (classes.length)
        attrs.unshift(`class="${escapeAttr(classes.join(' '))}"`)
      // Reveal interaction: cards and their picks.
      const card = cardIndex.get(n)
      if (card !== undefined) attrs.push(`data-gros-card="${card}"`)
      const step = stepOf.get(n)
      if (step !== undefined) {
        const to = attr(n, 'href')!.slice(1)
        attrs.push(
          `data-gros-step="${step}"`,
          `data-gros-to="t-${escapeAttr(to)}"`,
          'aria-hidden="true"',
          'tabindex="-1"'
        )
      }
      let tagOut = tag
      if (tag === 'a' && step === undefined) tagOut = 'span'
      if (tag === 'button') attrs.push('type="button"', 'tabindex="-1"')
      const open = `<${tagOut}${attrs.length ? ' ' + attrs.join(' ') : ''}>`
      if (voidElements.has(tag)) {
        out += open
        continue
      }
      if (textSlot) {
        bound.add(textSlot)
        out += `${open}{{gros:${textSlot}}}</${tagOut}>`
        continue
      }
      out += `${open}${write(n.childNodes, depth + 1)}</${tagOut}>`
    }
    return out
  }
  const compiledHtml = write(root.childNodes, 0).trim()
  for (const [what, n] of dropped)
    issues.push({
      severity: 'warning',
      message: `Removed ${what}${n > 1 ? ` (${n} times)` : ''}: not supported in popup templates`
    })
  if (
    !compiledHtml.replace(/<[^>]*>/g, '').trim() &&
    !/<img\s/.test(compiledHtml) &&
    !/class=/.test(compiledHtml)
  )
    issues.push({
      severity: 'error',
      message: 'Nothing is left to show. Paste the template’s HTML'
    })

  if (movedStyles.length) css = `${movedStyles.join('\n')}\n${css}`
  const cssOut = compileCss(css, colorMap, issues)
  if (
    interaction.kind === 'reveal' &&
    interaction.nextClass &&
    !cssOut.classes.includes(interaction.nextClass)
  )
    issues.push({
      severity: 'warning',
      message: `The CSS never styles .${interaction.nextClass}; GROS’s own next button will show after the last pick`
    })
  for (const { literal } of schema.colors)
    if (!cssOut.colors.some((c) => c.literal === literal))
      issues.push({
        severity: 'warning',
        message: `The colour ${literal} in the mapping is not used by the CSS`
      })

  const detectedColors = new Map(cssOut.colors.map((c) => [c.literal, c.count]))
  for (const literal of inlineColors)
    detectedColors.set(literal, (detectedColors.get(literal) ?? 0) + 1)
  return {
    compiled: {
      html: compiledHtml,
      css: cssOut.css,
      interaction,
      boundSlots: [...bound],
      ...(boundImages.size ? { boundImages: [...boundImages] } : {}),
      ...(schema.layout ? { layout: schema.layout } : {}),
      ...(schema.copy ? { copy: schema.copy } : {}),
      ...splitOptions(schema),
      detected: {
        colors: [...detectedColors]
          .map(([literal, count]) => ({ literal, count }))
          .sort(
            (a, b) => b.count - a.count || a.literal.localeCompare(b.literal)
          ),
        classes: [...new Set([...cssOut.classes, ...htmlClasses])]
      }
    },
    issues
  }
}
