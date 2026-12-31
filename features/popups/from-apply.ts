import { asksFirst } from './brand-values'
import type { CompiledTemplate } from './compile'
import { parseQuestions, type PopupContent } from './content'
import { contrast, luminance } from './contrast'
import type { PopupFromInput, PopupFromOutput } from './from-agent'
import type { SlotValues, TextSlot } from './slots'

/**
 * POP-FROM-001: turns what the agent saw into the brand's own popup: the
 * nearest published style, the brand's colours in the same tone, and the
 * new words, each checked. Pure: no AI, no network.
 */

export type LibraryStyle = {
  template: {
    id: string
    title: string
    description: string
    category: string
    tags: string[]
  }
  version: { version: number; compiled: CompiledTemplate }
}

const isGame = (s: LibraryStyle) =>
  s.version.compiled.interaction.kind === 'reveal'

/**
 * What the agent chooses from: the published styles in the split layout. A
 * mystery style hides the offer, so a headline that leads into it would
 * end in nothing.
 */
export const pickable = (gallery: readonly LibraryStyle[]) =>
  gallery.filter(
    ({ version: { compiled } }) =>
      compiled.layout === 'split' && !compiled.mystery
  )

export const styleList = (
  styles: readonly LibraryStyle[]
): PopupFromInput['styles'] =>
  styles.map((s) => ({
    title: s.template.title,
    what: s.template.description.slice(0, 160),
    kind: isGame(s) ? 'game' : asksFirst(s.template) ? 'questions' : 'other'
  }))

/**
 * The style to build on, and whether its own drawing is left out. The
 * agent's number counts only when that style really is of the kind it saw.
 */
export function chooseBase(
  styles: readonly LibraryStyle[],
  seen: Pick<PopupFromOutput, 'first' | 'style'>
): { style: LibraryStyle; plain: boolean } | null {
  const named = seen.style > 0 ? styles[seen.style - 1] : undefined
  const kinds = styleList(styles)
  const want =
    seen.first === 'game' || seen.first === 'questions' ? seen.first : 'other'
  const kind = (k: string) => styles.filter((_, i) => kinds[i]!.kind === k)
  // Questions can be asked by any style; a library without the kind he saw
  // still gives him a plain popup.
  const ofKind = kind(want).length ? kind(want) : kind('other')
  if (named && ofKind.includes(named)) return { style: named, plain: false }
  const bare = [...ofKind].sort(
    (a, b) => a.version.compiled.html.length - b.version.compiled.html.length
  )
  // The first game in the library, not the shortest one.
  const style = want === 'game' ? ofKind[0] : bare[0]
  return style ? { style, plain: !isGame(style) } : null
}

const readable = (on: string) =>
  contrast('#ffffff', on) >= contrast('#1c1c1c', on) ? '#ffffff' : '#1c1c1c'

/** The brand's own colours, in the tone of the picture. */
export function toned(
  values: Pick<
    SlotValues,
    'primary' | 'onPrimary' | 'surface' | 'text' | 'muted'
  >,
  tone: PopupFromOutput['tone'],
  brandColors: readonly string[]
) {
  const { primary } = values
  if (tone === 'brand') {
    const text = readable(primary)
    // The button turns around: it has to stand out on the brand's colour.
    return {
      surface: primary,
      text,
      muted: text,
      primary: text,
      onPrimary: contrast(primary, text) >= 4.5 ? primary : readable(text)
    }
  }
  if (tone === 'dark') {
    const surface =
      brandColors
        .map((c) => c.toLowerCase())
        .filter((c) => /^#[0-9a-f]{6}$/.test(c) && luminance(c) < 0.03)
        .sort((a, b) => luminance(b) - luminance(a))[0] ?? '#161616'
    const main = contrast(primary, surface) >= 3 ? primary : '#ffffff'
    return {
      surface,
      text: '#ffffff',
      muted: '#d6d6d6',
      primary: main,
      onPrimary: readable(main)
    }
  }
  return {
    surface: values.surface,
    text: values.text,
    muted: values.muted,
    primary,
    onPrimary: values.onPrimary
  }
}

const amounts =
  'half|third|quarter|five|ten|fifteen|twenty|twenty-five|thirty|forty|fifty|sixty|seventy|eighty|ninety'
/**
 * Words a generated popup may never say by itself: an amount off, money,
 * something for nothing, a sale, a deadline or a link. The picture shows
 * another brand's offer; this brand's own is always added by code.
 */
const promises = new RegExp(
  [
    '\\d\\s*%',
    '[$€£¥₹<>]',
    '\\d\\s*(?:usd|eur|gbp|dollars?|euros?|pounds?|off\\b)',
    `\\b(?:${amounts})\\b.*\\boff\\b`,
    '(?<!\\bshow )\\boff (?:your|the|all|every|any|everything|first|selected)\\b',
    '\\bhalf[- ]price\\b',
    '\\b(?:one|two|three|four|\\d)[- ](?:for|plus)[- ](?:the price|one|two|three|\\d)\\b',
    '\\bbuy (?:one|two|\\d)\\b',
    '\\b(?:free|freebies?|gratis|bogo|complimentary|cash ?back|giveaway|sale|percent|bonus)\\b',
    '\\bon (?:us|the house)\\b',
    '\\b(?:no|without) (?:charge|cost)\\b',
    '\\b(?:today only|last chance|hurry|expires?|ends? (?:today|tonight|soon))\\b',
    'https?:|www\\.'
  ].join('|'),
  'i'
)
/** Never in a headline, a line or a button; a quiz may ask about them. */
const loose = /\d|\bgifts?\b/i
const deals =
  /discount|coupon|voucher|\bcode\b|\bdeals?\b|\brewards?\b|\bsave\b|\bsavings?\b|\boffers?\b|\bprizes?\b|\bwin\b/i

export function safeWords(
  text: string,
  gives: boolean,
  place: 'copy' | 'quiz' = 'copy'
): string | null {
  const t = text.replace(/\s+/g, ' ').trim()
  if (!t || promises.test(t)) return null
  if (place === 'copy' && loose.test(t)) return null
  if (!gives && deals.test(t)) return null
  return t
}

const cornerRadius = { square: 0, soft: 10, round: 24 } as const
const buttonRadius = { square: 0, soft: 8, pill: 24 } as const

/** The brand's generated content, arranged and worded like the picture. */
export function applySeen(
  content: PopupContent,
  template: CompiledTemplate,
  seen: PopupFromOutput,
  options: { plain: boolean; brandColors: readonly string[] }
): PopupContent {
  const gives = content.offer.mode !== 'none'
  const game = template.interaction.kind === 'reveal'
  const questions =
    seen.first === 'questions' && !game
      ? parseQuestions(
          seen.questions.filter((q) =>
            [q.text, ...q.options].every((w) => safeWords(w, gives, 'quiz'))
          )
        ).questions
      : []
  const asks = questions.length > 0 ? questions : content.questions
  const opensOnEmail = seen.first === 'email' && !game && asks.length === 0
  const values = {
    ...content.values,
    ...toned(content.values, seen.tone, options.brandColors)
  }
  const sources = { ...content.sources }
  const say = (slot: TextSlot, words: string) => {
    const safe = safeWords(words, gives)
    if (!safe) return
    values[slot] = safe
    sources[slot] = 'brand_voice'
  }
  if (opensOnEmail) {
    // Without usable words of its own the page says what the offer page would.
    values.signupHeading = content.values.heading
    values.signupBody = content.values.body
    say('signupHeading', seen.words.heading)
    say('signupBody', seen.words.body)
    say('submitLabel', seen.words.button)
  } else {
    say('heading', seen.words.heading)
    say('body', seen.words.body)
    say('nextLabel', seen.words.button)
  }
  say('dismissLabel', seen.words.dismiss)
  const next: PopupContent = {
    ...content,
    values,
    sources,
    questions: asks,
    design: {
      ...content.design,
      'radius.card': cornerRadius[seen.corners],
      'radius.button': buttonRadius[seen.button],
      'button.style': seen.outline ? 'outline' : 'filled'
    },
    look: {
      photo: seen.photo === 'none' ? 'left' : seen.photo,
      align: seen.align,
      headline: seen.headline,
      caps: seen.caps,
      button: seen.button,
      opensOnEmail,
      plain: options.plain
    }
  }
  if (seen.photo === 'none') {
    // Left empty on purpose: GROS does not fill it again by itself.
    values.image = ''
    sources.image = 'owner'
    delete next.imageFocus
    delete next.imageUnchecked
    delete next.phoneImage
  }
  return next
}
