/**
 * POP-001: the brand slots a popup template can use. One fixed vocabulary,
 * so every template in the library is branded the same way: the popup
 * shell (close button, logo, picture, words, signup and success states)
 * uses all of them, and an uploaded layout maps its own colours and text
 * onto them in its schema (`./schema`). The values a brand fills in are
 * validated here before they are saved or rendered.
 */

export const colorSlots = [
  'primary',
  'onPrimary',
  'surface',
  'text',
  'muted'
] as const
export type ColorSlot = (typeof colorSlots)[number]

export const fontSlots = ['headingFont', 'bodyFont'] as const
export type FontSlot = (typeof fontSlots)[number]

export const textSlots = [
  'heading',
  'body',
  'gameHint',
  'nextLabel',
  'askHint',
  'askBackLabel',
  'signupHeading',
  'signupBody',
  'emailLabel',
  'submitLabel',
  'consentText',
  'privacyLabel',
  'smsConsentText',
  'successHeading',
  'successBody',
  'dismissLabel',
  'teaserLabel',
  'offerValue',
  'offerSuffix'
] as const
export type TextSlot = (typeof textSlots)[number]

export const imageSlots = ['logo', 'image'] as const
export type ImageSlot = (typeof imageSlots)[number]

export type SlotKey = ColorSlot | FontSlot | TextSlot | ImageSlot | 'privacyUrl'

export type SlotValues = Record<ColorSlot, string> &
  Record<FontSlot, string> &
  Record<TextSlot, string> &
  Record<ImageSlot, string> & { privacyUrl: string }

export const slotLabels: Record<SlotKey, string> = {
  primary: 'Main colour',
  onPrimary: 'Text on main colour',
  surface: 'Background',
  text: 'Text colour',
  muted: 'Secondary text colour',
  headingFont: 'Heading font',
  bodyFont: 'Body font',
  heading: 'Headline',
  body: 'Intro text',
  gameHint: 'Game hint',
  nextLabel: 'Button after the reveal',
  askHint: 'Questions hint',
  askBackLabel: 'Back button (questions)',
  signupHeading: 'Signup headline',
  signupBody: 'Signup text',
  emailLabel: 'Email field label',
  submitLabel: 'Submit button',
  consentText: 'Email consent wording',
  privacyLabel: 'Privacy link text',
  smsConsentText: 'SMS consent wording',
  successHeading: 'Success headline',
  successBody: 'Success text',
  dismissLabel: 'Dismiss link',
  teaserLabel: 'Reopen tab text',
  offerValue: 'Reward value (for example 10%)',
  offerSuffix: 'Reward words (for example Off)',
  logo: 'Logo',
  image: 'Picture',
  privacyUrl: 'Privacy policy link'
}

/** Longest text per slot (characters). */
export const textLimits: Record<TextSlot, number> = {
  heading: 80,
  body: 240,
  gameHint: 120,
  nextLabel: 40,
  askHint: 120,
  askBackLabel: 20,
  signupHeading: 80,
  signupBody: 240,
  emailLabel: 40,
  submitLabel: 40,
  consentText: 500,
  privacyLabel: 40,
  smsConsentText: 500,
  successHeading: 80,
  successBody: 300,
  dismissLabel: 40,
  teaserLabel: 40,
  offerValue: 12,
  offerSuffix: 20
}

/** A brand font with a plain fallback, so a missing file never shows Times. */
export const brandFontFamily = (family: string) =>
  family ? `"${family}", system-ui, sans-serif` : ''

/** The neutral defaults a template starts from (never a brand's own). */
export const slotDefaults: SlotValues = {
  primary: '#0b7a3b',
  onPrimary: '#ffffff',
  surface: '#ffffff',
  text: '#1c1c1c',
  muted: '#5c5c5c',
  headingFont: '',
  bodyFont: '',
  heading: 'Pick 3 cards to reveal your reward',
  body: 'Join our email list for new arrivals and members-only news.',
  gameHint: 'Choose any three cards.',
  nextLabel: 'Claim my reward',
  askHint: 'Tap an answer to continue.',
  askBackLabel: 'Back',
  signupHeading: 'Where should we send it?',
  signupBody: 'Enter your email to join the list.',
  emailLabel: 'Email address',
  submitLabel: 'Sign me up',
  consentText:
    'By signing up you agree to receive marketing emails. You can unsubscribe at any time.',
  privacyLabel: 'Privacy policy',
  smsConsentText:
    'Yes, send me marketing text messages. Message frequency varies. Message and data rates may apply. Reply STOP to opt out.',
  successHeading: 'Thanks for signing up',
  successBody: 'We have received your sign-up.',
  dismissLabel: 'No thanks',
  teaserLabel: 'Reveal your reward',
  offerValue: '',
  offerSuffix: '',
  logo: '',
  image: '',
  privacyUrl: ''
}

const hex = /^#[0-9a-f]{6}$/i
const shortHex = /^#[0-9a-f]{3}$/i
/** A family name only: letters, digits, spaces, hyphens and apostrophes. */
const fontName = /^[\p{L}\p{N} '-]{1,60}$/u

export function normalHex(value: string): string | null {
  const v = value.trim()
  if (hex.test(v)) return v.toLowerCase()
  if (shortHex.test(v))
    return `#${[...v.slice(1)].map((c) => c + c).join('')}`.toLowerCase()
  return null
}

/**
 * An address a storefront may load a picture from: https only, no user
 * name, no quotes, brackets or spaces that could break out of an
 * attribute or a CSS `url()`.
 */
export function safeImageUrl(value: string): string | null {
  const v = value.trim()
  if (!v || v.length > 600 || /["'<>()\\\s]/.test(v)) return null
  try {
    const u = new URL(v)
    if (u.protocol !== 'https:' || u.username || u.password) return null
    return u.toString()
  } catch {
    return null
  }
}

/** A privacy link: https (or a page on the same site, like `/policies/privacy-policy`). */
export function safeLinkUrl(value: string): string | null {
  const v = value.trim()
  if (!v) return null
  if (/^\/[^\s"'<>\\]{0,300}$/.test(v) && !v.startsWith('//')) return v
  return safeImageUrl(v)
}

export function safeFontName(value: string): string | null {
  const v = value.trim()
  return v === '' ? '' : fontName.test(v) ? v : null
}

/** Plain text for a slot: control characters removed, trimmed, limited. */
export function cleanText(value: string, max: number) {
  return value
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max)
}

export type SlotProblem = { slot: SlotKey; message: string }

/**
 * Validates and cleans every slot value. Unknown keys are dropped; a bad
 * colour, font, picture or link is reported and replaced by the default,
 * so a render never contains it.
 */
export function cleanSlotValues(input: Partial<Record<string, unknown>>): {
  values: SlotValues
  problems: SlotProblem[]
} {
  const values = { ...slotDefaults }
  const problems: SlotProblem[] = []
  const str = (k: string) =>
    typeof input[k] === 'string' ? (input[k] as string) : undefined
  for (const k of colorSlots) {
    const v = str(k)
    if (v === undefined) continue
    const c = normalHex(v)
    if (c) values[k] = c
    else problems.push({ slot: k, message: 'Use a colour like #1a2b3c' })
  }
  for (const k of fontSlots) {
    const v = str(k)
    if (v === undefined) continue
    const f = safeFontName(v)
    if (f !== null) values[k] = f
    else
      problems.push({
        slot: k,
        message: 'Use a font name of letters, numbers and spaces'
      })
  }
  for (const k of textSlots) {
    const v = str(k)
    if (v === undefined) continue
    values[k] = cleanText(v, textLimits[k])
  }
  for (const k of imageSlots) {
    const v = str(k)
    if (v === undefined || v.trim() === '') {
      if (v !== undefined) values[k] = ''
      continue
    }
    const u = safeImageUrl(v)
    if (u) values[k] = u
    else
      problems.push({
        slot: k,
        message: 'Use a picture address that starts with https://'
      })
  }
  const link = str('privacyUrl')
  if (link !== undefined) {
    if (link.trim() === '') values.privacyUrl = ''
    else {
      const u = safeLinkUrl(link)
      if (u) values.privacyUrl = u
      else
        problems.push({
          slot: 'privacyUrl',
          message: 'Use a link that starts with https:// or /'
        })
    }
  }
  return { values, problems }
}
