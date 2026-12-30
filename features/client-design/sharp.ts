import { parse, type DefaultTreeAdapterTypes as T } from 'parse5'
import { styleEdits } from './style-edits'

/**
 * FLOW-SHARP-001: pills (fully round buttons and tags), soft shadows and round
 * cards make an email look made by AI. GROS makes them sharp by itself and
 * never holds a design for them. A real circle, such as a face or a round
 * badge, stays, and so does what the owner asked for.
 */
/** Barely rounded still reads as sharp; more becomes a square corner. */
const mostRound = 4
/** A button, tag or badge holds only a few words. */
const smallThing = 60

const radius =
  /((?:-webkit-|-moz-)?border(?:-(?:top|bottom)-(?:left|right))?-radius\s*:)([^;]*)/gi
const shadow = /(^|;)\s*(?:-webkit-|-moz-)?box-shadow\s*:[^;]*/gi

const thing =
  '(?:buttons?|corners?|edges?|shapes?|cards?|tags?|labels?|photos?|pictures?|images?|boxes|sections?)'
const round = '(?:round(?:ed|er)?|pill(?:s|[ -]shaped)?|curved|soft(?:er)?)'
const roundThing = new RegExp(
  `\\b${round}\\W+(?:\\w+\\W+){0,2}${thing}\\b|\\b${thing}\\W+(?:\\w+\\W+){0,3}${round}\\b|\\b(?:drop|box|soft)[ -]shadows?\\b`,
  'i'
)
const against =
  /\b(?:no|not|without|remove|less|never|stop|don[’']?t|avoid|rid of|too|instead of|take (?:out|away))\b/i
/** The owner asked for round shapes or a shadow themselves. */
export const asksForRound = (words: readonly string[]) =>
  words.some((said) =>
    said
      .split(/[.,;!?\n]|\bbut\b/i)
      .some((part) => roundThing.test(part) && !against.test(part))
  )

const px = (css: string, name: string) =>
  css.match(
    new RegExp(`(?:^|;)\\s*${name}\\s*:\\s*(\\d+(?:\\.\\d+)?)px`, 'i')
  )?.[1]
const attr = (el: T.Element, name: string) =>
  el.attrs.find((a) => a.name === name)?.value
/** As wide as it is high, so its round corners make a circle. */
function isCircle(el: T.Element, css: string) {
  const width = px(css, 'width') ?? attr(el, 'width')?.replace(/px$/, '')
  const height = px(css, 'height') ?? attr(el, 'height')?.replace(/px$/, '')
  return !!width && width === height
}
const isRound = (value: string) =>
  [...value.matchAll(/(\d+(?:\.\d+)?)(px|r?em|%|pt)?/gi)].some(([, n, unit]) =>
    unit === '%' || /em$/i.test(unit ?? '')
      ? Number(n) > (unit === '%' ? 0 : 0.25)
      : Number(n) > mostRound
  )

function words(node: T.ParentNode): string {
  return node.childNodes
    .map((child) =>
      child.nodeName === '#text'
        ? (child as T.TextNode).value
        : 'tagName' in child
          ? words(child)
          : ''
    )
    .join('')
}
const holdsPicture = (node: T.ParentNode): boolean =>
  node.childNodes.some(
    (child) =>
      'tagName' in child && (child.tagName === 'img' || holdsPicture(child))
  )

export function sharpen(
  html: string,
  /**
   * `all`: every shape. Else only buttons, tags and other small things: a
   * campaign keeps the cards and photos of the design it is built after.
   */
  rule: { all: boolean; asked?: readonly string[] }
) {
  if (asksForRound(rule.asked ?? []))
    return { fix: (part: string) => part, changed: 0 }
  const changed = new Map<T.Element, string>()
  const visit = (node: T.ParentNode) => {
    for (const el of node.childNodes) {
      if (!('tagName' in el) || el.tagName === 'style') continue
      visit(el)
      const css = attr(el, 'style') ?? ''
      if (!css || !/radius|shadow/i.test(css)) continue
      const text = words(el).replace(/\s+/g, ' ').trim()
      if (
        !rule.all &&
        !(text && text.length <= smallThing && !holdsPicture(el))
      )
        continue
      const circle = isCircle(el, css)
      const sharp = css
        .replace(radius, (whole, name: string, value: string) =>
          circle || !isRound(value) ? whole : `${name}0`
        )
        .replace(shadow, '$1')
        .replace(/;{2,}/g, ';')
        .replace(/^;/, '')
      if (sharp !== css) changed.set(el, sharp)
    }
  }
  visit(parse(html, { sourceCodeLocationInfo: true }))
  const edit = styleEdits(html, changed)
  return {
    // Outlook draws its own round buttons, in a comment of the email.
    fix: (part: string) =>
      edit(part).replace(/(\sarcsize\s*=\s*")(\d+)(?:%|f)?"/gi, '$10%"'),
    changed: changed.size
  }
}
