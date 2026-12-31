import { opensOnEmail } from './look'
import type { CompiledTemplate } from './compile'
import {
  offerLabel,
  popupPresentationCopy,
  splitPresentationCopy,
  type PopupContent
} from './content'
import type { PopupStep } from './steps'
import { slotLabels, textLimits, type TextSlot } from './slots'

/**
 * POP-EDIT-001: the words the owner can change on one page of the popup, in
 * the order a shopper reads them. It follows what `./render` and `./split`
 * draw (`words.test.ts` compares the two), so no field here does nothing.
 * Consent, privacy and the offer's own words are changed in Rules and Offer.
 */
export type PageWord = {
  slot: TextSlot
  label: string
  /** What the field holds: the owner's words, or the ones GROS shows. */
  value: string
  limit: number
  /** More than one line of text. */
  long: boolean
  /** A button or label that cannot be blank. */
  required: boolean
  /** The popup says it a little differently, for example with the offer. */
  shown?: string
}
export type WordsPage = 'teaser' | PopupStep

/** Changed in Rules or Offer, also when a style draws them itself. */
const elsewhere: ReadonlySet<TextSlot> = new Set([
  'consentText',
  'smsConsentText',
  'privacyLabel',
  'offerValue',
  'offerSuffix'
])
const required: ReadonlySet<TextSlot> = new Set([
  'nextLabel',
  'submitLabel',
  'emailLabel',
  'askBackLabel',
  'teaserLabel'
])
const labels: Partial<Record<TextSlot, string>> = {
  nextLabel: 'Button',
  submitLabel: 'Button',
  emailLabel: 'Email box',
  gameHint: 'Hint',
  askHint: 'Hint',
  askBackLabel: 'Back link',
  dismissLabel: 'No-thanks link',
  teaserLabel: 'Teaser text'
}

/** The slots drawn on this page, top to bottom. */
function slotsOf(
  template: CompiledTemplate,
  content: PopupContent,
  page: WordsPage
): TextSlot[] {
  if (page === 'teaser') return content.display.teaser ? ['teaserLabel'] : []
  const split = template.layout === 'split'
  const game = template.interaction.kind === 'reveal'
  const asks = content.questions.length > 0
  const back: TextSlot[] = content.questions.length > 1 ? ['askBackLabel'] : []
  // The style's own layout is drawn once, on the first page.
  const first = game
    ? 'game'
    : asks
      ? 'ask'
      : split && !opensOnEmail(content)
        ? 'hook'
        : 'signup'
  const own = page === first ? template.boundSlots : []
  const body: TextSlot[] =
    !split && template.boundSlots.includes('body') && page !== first
      ? []
      : ['body']
  const all = ((): TextSlot[] => {
    switch (page) {
      case 'hook':
        return ['heading', 'body', ...own, 'nextLabel', 'dismissLabel']
      case 'game':
        return split
          ? ['heading', 'body', ...own, 'nextLabel', 'dismissLabel']
          : ['heading', 'body', 'gameHint', ...own, 'nextLabel', 'dismissLabel']
      case 'won':
        return ['dismissLabel']
      case 'ask':
        return split
          ? [
              'heading',
              'body',
              ...own,
              ...back,
              ...(game ? [] : (['dismissLabel'] as const))
            ]
          : ['heading', ...body, ...own, 'askHint', ...back, 'dismissLabel']
      case 'signup':
        return [
          ...(split || page !== first
            ? (['signupHeading', 'signupBody'] as const)
            : (['heading', 'body'] as const)),
          ...own,
          'emailLabel',
          'submitLabel',
          // The split layout has the link on its first page alone.
          ...(split && page !== first ? [] : (['dismissLabel'] as const))
        ]
      case 'phone':
        return []
      case 'success':
        return ['successHeading', 'successBody']
    }
  })()
  return [...new Set(all)].filter((slot) => !elsewhere.has(slot))
}

/** What the split layout makes of a text, when that is not the text itself. */
function redrawn(
  template: CompiledTemplate,
  content: PopupContent,
  page: WordsPage,
  slot: TextSlot,
  text: string
): string {
  const reward = offerLabel(content.offer)
  if (template.layout !== 'split' || !reward) return text
  if (template.mystery) {
    if (slot === 'signupHeading' && text.includes(reward))
      return 'Unlock your mystery offer'
    if (slot === 'signupBody' && text.includes('claim your'))
      return 'Enter your email to open it.'
    return text
  }
  if (
    page === 'hook' &&
    slot === 'heading' &&
    !text.toLowerCase().includes(reward.toLowerCase())
  )
    return text.endsWith('?')
      ? `${text.slice(0, -1)} ${reward}?`
      : `${text} ${reward}`
  return text
}

export function pageWords(
  template: CompiledTemplate,
  content: PopupContent,
  brandName: string,
  page: WordsPage
): PageWord[] {
  const copy: Partial<Record<TextSlot, string>> =
    template.layout === 'split'
      ? splitPresentationCopy(content, brandName)
      : popupPresentationCopy(content)
  return slotsOf(template, content, page).map((slot) => {
    const own = content.sources[slot] === 'owner'
    const said = own
      ? content.values[slot]
      : (copy[slot] ?? content.values[slot])
    const drawn = redrawn(template, content, page, slot, said)
    // The hook adds the offer by itself: the field keeps the words without
    // it, so another offer never leaves the old one in the headline.
    const value = own || slot === 'heading' ? said : drawn
    return {
      slot,
      label: labels[slot] ?? slotLabels[slot],
      value,
      limit: textLimits[slot],
      long: textLimits[slot] > 40,
      required: required.has(slot),
      ...(drawn !== value ? { shown: drawn } : {})
    }
  })
}
