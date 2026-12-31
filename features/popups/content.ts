import { audienceKeys, type Audience } from './audience'
import { z } from 'zod'
import {
  maxOfferLabel,
  shopperOfferKinds,
  type ShopperGroup,
  type ShopperOfferKind
} from '@/features/offers/plan'
import { clampTokens, type SiteTokens } from '@/features/design-engine/tokens'
import type { FontFace } from './render'
import { opensOnEmail, popupLook, type PopupLook } from './look'
import {
  cleanSlotValues,
  safeFontName,
  safeImageUrl,
  slotDefaults,
  textLimits,
  type SlotKey,
  type SlotProblem,
  type SlotValues,
  type TextSlot
} from './slots'

/**
 * POP-001: a brand popup's saved content: the slot values (generated from
 * the brand, then edited), where each automatic value came from, the
 * chosen offer and Klaviyo list, SMS, display rules and the websites
 * allowed to show it. Everything is validated here on the server before
 * it is saved, rendered or published.
 */

export const valueSources = [
  'owner',
  'brand_name',
  'brand_logo',
  'brand_kit',
  'site_tokens',
  'site_fonts',
  'site_privacy',
  'photo_library',
  'brand_voice',
  'offer',
  'template_default'
] as const
export type ValueSource = (typeof valueSources)[number]

export const sourceWords: Record<ValueSource, string> = {
  owner: 'Edited by you',
  brand_name: 'Your brand name',
  brand_logo: 'Your logo',
  brand_kit: 'Your brand colours',
  site_tokens: 'Your website’s look',
  site_fonts: 'Your website’s fonts',
  site_privacy: 'Your website’s privacy policy',
  photo_library: 'Your photo library',
  brand_voice: 'Written for your brand',
  offer: 'Your approved offer',
  template_default: 'The style’s default'
}

export type ContentProblem = { field: string; message: string }

export type PopupOffer =
  | { mode: 'none'; picked?: true }
  | {
      mode: 'code'
      codeId: string
      code: string
      percent: number
      /** The owner picked it for this popup (POP-OFFER-202). */
      picked?: true
    }
  /** An offer that is not a percent, with its saved words. */
  | {
      mode: 'offer'
      offerId: string
      kind: ShopperOfferKind
      label: string
      /** Null: the store applies it, or there is nothing to enter. */
      code: string | null
      picked?: true
    }

export type PopupList = {
  id: string
  name: string
  optIn: 'single' | 'double' | 'unknown'
}

export type DisplayRules = {
  mode?: 'ai' | 'manual'
  delaySeconds: number
  devices: 'all' | 'desktop' | 'mobile'
  include: string[]
  exclude: string[]
  /** Days the popup stays closed after a visitor dismisses it. */
  dismissDays: number
  /** Days it stays closed after a visitor signs up. */
  submitDays: number
  /** A small tab that reopens it after a dismissal. */
  teaser: boolean
  teaserPosition?: 'bottom_left' | 'bottom_right'
  teaserTiming?: 'after' | 'before' | 'before_and_after'
  teaserShape?: 'pill' | 'rectangle'
  teaserClose?: boolean
  /** POP-VISIT-302: visitors it never shows to; absent: everyone sees it. */
  hideFrom?: Audience[]
}

export const defaultDisplay: DisplayRules = {
  mode: 'ai',
  delaySeconds: 5,
  devices: 'all',
  include: [],
  // Never on the cart, checkout or account pages (the loader also refuses them).
  exclude: ['/checkout*', '/cart*', '/account*'],
  dismissDays: 7,
  submitDays: 365,
  teaser: true
}

/**
 * First-party data: a short question the visitor answers before the
 * sign-up (what Alia-style popups call a mini quiz). Each answer is stored
 * with the sign-up and sent to Klaviyo as a profile property named after
 * the question, so segments and flows can use it the same day.
 */
export type Question = { text: string; options: string[] }
export const questionLimits = {
  questions: 4,
  text: 80,
  /** Twelve: a birthday's month is one tap (POP-LIB-100). */
  options: 12,
  option: 40
} as const

/** What one group of shoppers gets instead (POP-OFFER-202). */
export type PopupGroup = {
  group: ShopperGroup
  offer: Exclude<PopupOffer, { mode: 'none' }>
  /** Big cart: from this amount, in the store's own currency. */
  over: number | null
}

export type VisitorWords = {
  same?: true
  headings?: Partial<Record<'returning' | ShopperGroup, string>>
}

export type PopupContent = {
  /**
   * Shoppers who get another offer than `offer`; from the owner's plan,
   * never typed. Absent: everyone gets the same.
   */
  groups?: PopupGroup[]
  /**
   * POP-VISIT-301: how other visitors are greeted. `headings`: the owner's
   * own words for one (GROS writes the rest). `same`: one greeting for all.
   */
  visitors?: VisitorWords
  values: SlotValues
  sources: Partial<Record<SlotKey, ValueSource>>
  offer: PopupOffer
  list: PopupList | null
  sms: { enabled: boolean }
  display: DisplayRules
  origins: string[]
  fontFaces: FontFace[]
  questions: Question[]
  /** Omitted for existing popups, which keep showing their approved code. */
  success?: { showCode: boolean }
  /** Snapshot of known website/owner design rules, never unknown defaults. */
  design?: SiteTokens
  /** Where a crop keeps the picture's subject (percent), for this picture only. */
  imageFocus?: { url: string; x: number; y: number }
  /**
   * POP-IMG-101: GROS's picture is a library photo not checked yet (a
   * product's main image or a website lifestyle photo). It is shown whole
   * on a soft brand-colour panel, never cropped, until its check is done.
   */
  imageUnchecked?: { url: string }
  /** POP-SPLIT-001: another clean photo, beside the phone number's page. */
  phoneImage?: { url: string }
  /** POP-FROM-001: how a popup made from a link or a picture is arranged. */
  look?: PopupLook
}

const questionSchema = z.object({
  text: z.string().trim().min(3).max(questionLimits.text),
  options: z
    .array(z.string().trim().min(1).max(questionLimits.option))
    .min(2)
    .max(questionLimits.options)
})

/** Cleans the owner's questions; drops what is unusable and says why. */
export function parseQuestions(input: unknown): {
  questions: Question[]
  problems: ContentProblem[]
} {
  const questions: Question[] = []
  const problems: ContentProblem[] = []
  const seen = new Set<string>()
  for (const raw of Array.isArray(input)
    ? input.slice(0, questionLimits.questions)
    : []) {
    const q = questionSchema.safeParse(raw)
    if (!q.success) {
      problems.push({
        field: 'questions',
        message:
          'A question needs its words (3 to 80 characters) and 2 to 12 answers of up to 40 characters.'
      })
      continue
    }
    const key = q.data.text.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    const options = [...new Set(q.data.options)]
    if (options.length < 2) {
      problems.push({
        field: 'questions',
        message: `“${q.data.text}” needs two different answers.`
      })
      continue
    }
    questions.push({ text: q.data.text, options })
  }
  return { questions, problems }
}

const path = z
  .string()
  .trim()
  .max(200)
  .regex(
    /^\/[A-Za-z0-9/_\-.*%~]*$/,
    'A page path starts with / (use * as a wildcard)'
  )

const displaySchema = z.object({
  mode: z.enum(['ai', 'manual']).optional(),
  delaySeconds: z.coerce.number().int().min(0).max(120),
  devices: z.enum(['all', 'desktop', 'mobile']),
  include: z.array(path).max(20),
  exclude: z.array(path).max(20),
  dismissDays: z.coerce.number().int().min(0).max(365),
  submitDays: z.coerce.number().int().min(1).max(3650),
  teaser: z.boolean(),
  teaserPosition: z.enum(['bottom_left', 'bottom_right']).optional(),
  teaserTiming: z.enum(['after', 'before', 'before_and_after']).optional(),
  teaserShape: z.enum(['pill', 'rectangle']).optional(),
  teaserClose: z.boolean().optional(),
  hideFrom: z.array(z.enum(audienceKeys)).max(4).optional()
})

/** A storefront origin: https://shop.example.com, or http://localhost for testing. */
export function cleanOrigin(value: string): string | null {
  const v = value.trim().replace(/\/+$/, '')
  if (!v) return null
  try {
    const u = new URL(v)
    if (u.username || u.password || u.pathname !== '/' || u.search || u.hash)
      return null
    const local = u.hostname === 'localhost' || u.hostname === '127.0.0.1'
    if (u.protocol === 'https:' && !local && u.hostname.includes('.'))
      return u.origin
    if (u.protocol === 'http:' && local) return u.origin
    return null
  } catch {
    return null
  }
}

const fontFaceSchema = z.object({
  family: z.string(),
  url: z.string(),
  weight: z.number().int().min(100).max(900),
  italic: z.boolean()
})

const picked = z.literal(true).optional()
const offerSchema = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('none'), picked }),
  z.object({
    mode: z.literal('code'),
    codeId: z.uuid(),
    code: z.string().regex(/^[A-Za-z0-9_-]{3,40}$/),
    percent: z.number().int().min(1).max(100),
    picked
  }),
  z.object({
    mode: z.literal('offer'),
    offerId: z.uuid(),
    kind: z.enum(shopperOfferKinds),
    label: z.string().trim().min(2).max(maxOfferLabel),
    code: z
      .string()
      .regex(/^[A-Za-z0-9_-]{3,40}$/)
      .nullable(),
    picked
  })
])

const groupsSchema = z
  .array(
    z.object({
      group: z.enum(['bought', 'big_cart', 'leaving']),
      offer: offerSchema.refine((o) => o.mode !== 'none'),
      over: z.number().positive().max(100_000).nullable()
    })
  )
  .max(3)

const visitorHeading = z
  .string()
  .trim()
  .max(textLimits.heading)
  .regex(/^[^<>]*$/)
  .optional()
const visitorsSchema = z.object({
  same: z.literal(true).optional(),
  headings: z
    .object({
      returning: visitorHeading,
      bought: visitorHeading,
      big_cart: visitorHeading,
      leaving: visitorHeading
    })
    .optional()
})

const listSchema = z.object({
  id: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9_-]{1,64}$/, 'Use the list’s Klaviyo ID'),
  name: z.string().trim().max(120),
  optIn: z.enum(['single', 'double', 'unknown'])
})

/**
 * Reads content from the database or the editor. Never throws: anything
 * unusable falls back to a safe default and is reported.
 */
export function parseContent(input: unknown): {
  content: PopupContent
  problems: ContentProblem[]
} {
  const o = (input && typeof input === 'object' ? input : {}) as Record<
    string,
    unknown
  >
  const problems: ContentProblem[] = []
  const { values, problems: slotProblems } = cleanSlotValues(
    (o.values && typeof o.values === 'object' ? o.values : {}) as Record<
      string,
      unknown
    >
  )
  problems.push(
    ...slotProblems.map((p: SlotProblem) => ({
      field: p.slot,
      message: p.message
    }))
  )
  const sources: PopupContent['sources'] = {}
  if (o.sources && typeof o.sources === 'object')
    for (const [k, s] of Object.entries(o.sources as Record<string, unknown>))
      if (
        k in slotDefaults &&
        (valueSources as readonly string[]).includes(String(s))
      )
        sources[k as SlotKey] = s as ValueSource
  const offer = offerSchema.safeParse(o.offer)
  if (o.offer !== undefined && !offer.success)
    problems.push({ field: 'offer', message: 'Choose an offer again' })
  const groups = groupsSchema.safeParse(o.groups ?? [])
  if (!groups.success)
    problems.push({ field: 'offer', message: 'Choose an offer again' })
  const visitors = visitorsSchema.safeParse(o.visitors ?? {})
  if (!visitors.success)
    problems.push({
      field: 'heading',
      message: `Keep a headline under ${textLimits.heading} characters, without < or >`
    })
  // An emptied headline is GROS's greeting again.
  const headings = Object.fromEntries(
    Object.entries(visitors.data?.headings ?? {}).filter(([, h]) => h)
  )
  const same = visitors.data?.same
  let list: PopupList | null = null
  if (o.list != null) {
    const l = listSchema.safeParse(o.list)
    if (l.success) list = l.data
    else
      problems.push({
        field: 'list',
        message: l.error.issues[0]?.message ?? 'Choose a list again'
      })
  }
  const display = displaySchema.safeParse({
    ...defaultDisplay,
    ...(o.display as object)
  })
  if (!display.success)
    problems.push({
      field: 'display',
      message: display.error.issues[0]?.message ?? 'Check the display rules'
    })
  const origins: string[] = []
  for (const raw of Array.isArray(o.origins) ? o.origins.slice(0, 20) : []) {
    const c = cleanOrigin(String(raw))
    if (c) {
      if (!origins.includes(c)) origins.push(c)
    } else
      problems.push({
        field: 'origins',
        message: `“${String(raw).slice(0, 80)}” is not a website address like https://shop.example.com`
      })
  }
  const fontFaces: FontFace[] = []
  for (const f of Array.isArray(o.fontFaces) ? o.fontFaces.slice(0, 8) : []) {
    const p = fontFaceSchema.safeParse(f)
    if (!p.success) continue
    const family = safeFontName(p.data.family)
    const url = safeImageUrl(p.data.url)
    if (family && url) fontFaces.push({ ...p.data, family, url })
  }
  const sms =
    o.sms && typeof o.sms === 'object' ? (o.sms as Record<string, unknown>) : {}
  const asked = parseQuestions(o.questions)
  problems.push(...asked.problems)
  const success = z.object({ showCode: z.boolean() }).safeParse(o.success)
  const focus = z
    .object({
      // A popup picture's own limit (`safeImageUrl`, 600 characters).
      url: z.string().max(600),
      x: z.number().int().min(0).max(100),
      y: z.number().int().min(0).max(100)
    })
    .strict()
    .safeParse(o.imageFocus)
  const unchecked = z
    .object({ url: z.string().max(600) })
    .strict()
    .safeParse(o.imageUnchecked)
  const phoneImage = z
    .object({ url: z.string().max(600) })
    .strict()
    .safeParse(o.phoneImage)
  const look = popupLook.safeParse(o.look)
  if (o.success !== undefined && !success.success)
    problems.push({
      field: 'success',
      message: 'Choose whether to show the code after sign-up.'
    })
  return {
    content: {
      values,
      sources,
      offer: offer.success ? offer.data : { mode: 'none' },
      ...(groups.success && groups.data.length
        ? { groups: groups.data as PopupGroup[] }
        : {}),
      ...(same || Object.keys(headings).length
        ? {
            visitors: {
              ...(same ? { same } : {}),
              ...(Object.keys(headings).length ? { headings } : {})
            }
          }
        : {}),
      list,
      sms: { enabled: sms.enabled === true },
      display: display.success ? display.data : defaultDisplay,
      origins,
      fontFaces,
      questions: asked.questions,
      ...(success.success ? { success: success.data } : {}),
      ...(focus.success && safeImageUrl(focus.data.url)
        ? { imageFocus: focus.data }
        : {}),
      ...(unchecked.success && safeImageUrl(unchecked.data.url)
        ? { imageUnchecked: unchecked.data }
        : {}),
      ...(phoneImage.success && safeImageUrl(phoneImage.data.url)
        ? { phoneImage: phoneImage.data }
        : {}),
      ...(look.success ? { look: look.data } : {}),
      ...(o.design && typeof o.design === 'object' && !Array.isArray(o.design)
        ? { design: clampTokens(o.design as Record<string, unknown>) }
        : {})
    },
    problems
  }
}

/**
 * The owner's rule: the code is sent to the visitor by email. A popup shows
 * its code on screen only when the owner chose "Shown on screen"; a popup
 * that never saved the choice (older popups) sends it by email too.
 */
export function showsSuccessCode(content: Pick<PopupContent, 'success'>) {
  return content.success?.showCode === true
}

/** A code the popup does not show is sent to the visitor by email. */
export function sendsCodeByEmail(
  content: Pick<PopupContent, 'success' | 'offer'>
) {
  return offerCode(content.offer) !== null && !showsSuccessCode(content)
}

/** The code a visitor enters at checkout; null when there is none. */
export const offerCode = (offer: PopupOffer): string | null =>
  offer.mode === 'none' ? null : offer.code

/** The offer inside a sentence: "15% off", "free lip balm", "$10 off". */
export const offerInline = (label: string) =>
  label.replace(/^[A-Z](?=[a-z]+ )/, (c) => c.toLowerCase())

/** Generated words must not promise a code that the visitor cannot see. */
export function popupPresentationCopy(content: PopupContent) {
  const own = (slot: TextSlot, generated: string) =>
    content.sources[slot] === 'owner' ? content.values[slot] : generated
  const label = offerLabel(content.offer)
  const what = label ? offerInline(label) : ''
  if (sendsCodeByEmail(content)) {
    return {
      signupHeading: own('signupHeading', 'Where should we send your code?'),
      signupBody: own(
        'signupBody',
        `Enter your email and we'll send your ${what} code.`
      ),
      successHeading: own('successHeading', 'Check your inbox'),
      successBody: own(
        'successBody',
        `Your ${what} code is on its way. It can take a minute to arrive.`
      )
    }
  }
  // Shown on screen: the generic list line becomes the offer's own words.
  if (offerCode(content.offer))
    return {
      signupHeading: content.values.signupHeading,
      signupBody:
        content.sources.signupBody !== 'owner' &&
        content.values.signupBody === slotDefaults.signupBody
          ? `Enter your email to get your ${what} code.`
          : content.values.signupBody,
      successHeading: content.values.successHeading,
      successBody: content.values.successBody
    }
  // An offer with no code to enter: said as it is, never "your code".
  if (content.offer.mode === 'offer')
    return {
      signupHeading: own('signupHeading', 'Where should we send it?'),
      signupBody: own('signupBody', `Enter your email to get ${what}.`),
      successHeading: own('successHeading', 'You’re in'),
      successBody: own(
        'successBody',
        content.offer.kind === 'access'
          ? `You’re on the list for ${what}.`
          : `Your ${what} is added for you. No code needed.`
      )
    }
  // No offer: the plain list words. An explicit "not shown", or words left
  // from an offer the popup no longer gives, never promise a code.
  const hidden =
    content.success?.showCode === false ||
    (['signupHeading', 'successBody'] as const).some(
      (slot) =>
        content.sources[slot] !== 'owner' &&
        /\bcode\b/i.test(content.values[slot])
    )
  return {
    signupBody: content.values.signupBody,
    signupHeading:
      hidden && content.sources.signupHeading !== 'owner'
        ? 'Join our email list'
        : content.values.signupHeading,
    successHeading:
      hidden && content.sources.successHeading !== 'owner'
        ? slotDefaults.successHeading
        : content.values.successHeading,
    successBody:
      hidden && content.sources.successBody !== 'owner'
        ? slotDefaults.successBody
        : content.values.successBody
  }
}

/** POP-SPLIT-001: the link that closes the popup, on its first pages. */
export const splitDismiss = (gives: boolean) =>
  gives ? 'No thanks, I don’t like discounts' : 'No thanks'

/** The words beside the phone field: pressing the button is the consent. */
export const splitConsent = (brandName: string) =>
  `By submitting this form, you consent to receive informational (e.g., order updates) and/or marketing texts (e.g., cart reminders) from ${brandName}, including texts sent by autodialer. Consent is not a condition of purchase. Msg & data rates may apply. Msg frequency varies. Unsubscribe at any time by replying STOP or clicking the unsubscribe link (where available). Text HELP for help.`.slice(
    0,
    500
  )

/**
 * POP-SPLIT-001: the same words as `popupPresentationCopy`, said the way the
 * split layout draws them: "You’ve got 10% off", "Welcome to <store>". The
 * owner's own words always win.
 */
export function splitPresentationCopy(
  content: PopupContent,
  brandName: string
) {
  const said = popupPresentationCopy(content)
  const own = (slot: TextSlot, generated: string) =>
    content.sources[slot] === 'owner' ? content.values[slot] : generated
  const label = offerLabel(content.offer)
  // POP-FROM-001: a first page with the email field has its own words, and
  // the layout adds the offer to them.
  const opens = opensOnEmail(content)
  const what =
    content.offer.mode === 'code' ? 'discount' : label ? offerInline(label) : ''
  return {
    ...said,
    ...(label
      ? {
          signupHeading: own('signupHeading', `You’ve got ${label}`),
          signupBody: own(
            'signupBody',
            `Enter your email to claim your ${what}.`
          )
        }
      : { signupHeading: own('signupHeading', 'Join the list') }),
    ...(opens
      ? {
          signupHeading: content.values.signupHeading,
          signupBody: content.values.signupBody
        }
      : {}),
    successHeading: own('successHeading', `Welcome to ${brandName}`),
    ...(sendsCodeByEmail(content)
      ? {
          successBody: own(
            'successBody',
            'Your discount code is sent to your email.'
          )
        }
      : {})
  }
}

/** The reward line the popup shows, from the offer only (never invented). */
export function offerLabel(offer: PopupOffer): string | null {
  return offer.mode === 'code'
    ? `${offer.percent}% off`
    : offer.mode === 'offer'
      ? offer.label
      : null
}

/**
 * The words on the cards for an offer: the code's own percent. With no
 * approved offer the cards show a clear placeholder in previews, and the
 * popup cannot be published with a discount claim.
 */
export function offerSlotValues(offer: PopupOffer): {
  offerValue: string
  offerSuffix: string
} {
  if (offer.mode === 'code')
    return { offerValue: `${offer.percent}%`, offerSuffix: 'Off' }
  if (offer.mode === 'offer') {
    // "Free lip balm" is "Free" over "lip balm" on a card.
    const [first = '', ...rest] = offer.label.split(' ')
    return { offerValue: first, offerSuffix: rest.join(' ') }
  }
  return { offerValue: 'Offer', offerSuffix: 'to set' }
}

/** The same popup with this offer, and these for other shoppers (or none). */
export function giving(
  content: PopupContent,
  offer: PopupOffer,
  groups: PopupGroup[] = []
): PopupContent {
  const next = { ...content, offer }
  delete next.groups
  return groups.length ? { ...next, groups } : next
}
