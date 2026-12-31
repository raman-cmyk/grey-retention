import type { Route } from 'next'
import { clampTokens, type SiteTokens } from '@/features/design-engine/tokens'
import type { CompiledTemplate } from './compile'
import { contrast, luminance } from './contrast'
import { opensOnEmail } from './look'
import { cleanPhoto, type PhotoCheck } from './photo-check'
import {
  cleanOrigin,
  defaultDisplay,
  offerCode,
  splitConsent,
  splitDismiss,
  type PopupContent,
  type PopupGroup,
  type PopupList,
  type Question,
  type ValueSource
} from './content'
import type { FontFace } from './render'
import type { ShopperOffer } from '@/features/offers/plan'
import { bestCode, mainList, offersHref } from './autosetup'
import { codeOffer, withOffers, type NewVisitor } from './offer-pick'
import {
  bestPopupPhoto,
  imageSlotOf,
  refreshPhoto,
  type ImageSlot,
  type PhotoCandidate,
  type RankContext
} from './photo-pick'
import {
  normalHex,
  safeImageUrl,
  safeLinkUrl,
  slotDefaults,
  type SlotKey,
  type SlotValues,
  type TextSlot
} from './slots'

/**
 * POP-001: makes a brand's first version of a popup style from what GROS
 * already knows about the brand: its name, logo, brand-kit colours,
 * website fonts, photo library, approved offers and website. Pure and
 * deterministic (no AI call, no paid service); `readBrandInputs` in
 * `./data` gathers the inputs with the existing brand readers. Every value
 * records its source, and what is missing comes back with the one place
 * to fix it.
 */

export type BrandInputs = {
  brandName: string
  domain: string | null
  privacyUrl?: string | null
  logo: string | null
  colors: string[]
  fonts: { family: string; roles: ('heading' | 'body')[]; faces: FontFace[] }[]
  /**
   * With its one-time check (POP-FIX-105). POP-IMG-101: unchecked photos are
   * used only as safe fallbacks (`photo-pick.ts`).
   */
  photos: (PhotoCandidate & {
    kind: 'product' | 'lifestyle'
    /** Its description (untrusted text), when the library has one. */
    alt?: string | null
    check?: PhotoCheck | null
  })[]
  /** Library photos still waiting for their one-time check (POP-FIX-105). */
  photosChecking?: number
  /** Approved codes: active, unexpired and within the max discount. */
  codes: {
    id: string
    code: string
    percent: number
    expiresAt?: string | null
  }[]
  /** Offers that are not a percent, within the cost limit (POP-OFFER-202). */
  offers?: ShopperOffer[]
  /** What the owner chose for a new visitor; it is what a new popup gives. */
  newVisitor?: NewVisitor
  /** What the other groups of shoppers get instead. */
  groups?: PopupGroup[]
  maxDiscountPercent: number | null
  lists: PopupList[]
  /** The account has more lists than these: none is picked for the owner. */
  listsPartial?: boolean
  design?: SiteTokens
}

export type Missing = {
  field: string
  label: string
  fix: { label: string; href: Route }
}

/** A discovered link fills only an untouched blank; owner clearing is intentional. */
export function prefillPrivacy(
  content: PopupContent,
  url: string | null | undefined
): PopupContent {
  const policy = safeLinkUrl(url ?? '')
  if (
    !policy ||
    content.values.privacyUrl ||
    content.sources.privacyUrl === 'owner'
  )
    return content
  return {
    ...content,
    values: { ...content.values, privacyUrl: policy },
    sources: { ...content.sources, privacyUrl: 'site_privacy' }
  }
}

/**
 * POP-FIX-105, POP-IMG-101: a popup with no picture gets one when the
 * editor opens (it joins the next save, like the privacy link): the best
 * checked clean photo, else a safe unchecked fallback shown whole. GROS's
 * unchecked fallback that a check found words on is swapped for the next
 * one; once checked clean it is cropped around its subject. A picture the
 * owner removed or chose (`owner` source) stays as it is.
 */
export function prefillPhoto(
  content: PopupContent,
  photos: BrandInputs['photos'],
  slot: ImageSlot = { ratio: 0.7, phoneStrip: true },
  ctx: RankContext = {}
): PopupContent {
  return refreshPhoto(content, photos, slot, ctx)
}

/**
 * "Reset to brand style" while the brand's photos are still being checked
 * finds no clean photo yet. Rather than drop the popup's current picture,
 * it keeps it, unless that picture's own check found words or badges on it.
 * Once the checks are done, a reset uses only clean photos (or none).
 */
export function keepPhotoWhileChecking(
  current: PopupContent,
  fresh: PopupContent,
  brand: Pick<BrandInputs, 'photos' | 'photosChecking'>
): PopupContent {
  const image = current.values.image
  if (fresh.values.image || !image || !brand.photosChecking) return fresh
  const own = brand.photos.find((p) => p.url === image)
  if (own?.check && !cleanPhoto(own.check)) return fresh
  const next: PopupContent = {
    ...fresh,
    values: { ...fresh.values, image },
    sources: {
      ...fresh.sources,
      image: current.sources.image ?? 'photo_library'
    }
  }
  if (current.imageFocus?.url === image) next.imageFocus = current.imageFocus
  else delete next.imageFocus
  return next
}

export { contrast }
const saturation = (hex: string) => {
  const v = [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16))
  return Math.max(...v) - Math.min(...v)
}

/** The brand's main colour: the first kit colour that reads on white. */
export function pickColors(kit: readonly string[]) {
  const colors = kit.map((c) => normalHex(c)).filter((c): c is string => !!c)
  const main =
    colors.find((c) => saturation(c) > 30 && contrast(c, '#ffffff') >= 3) ??
    colors.find((c) => contrast(c, '#ffffff') >= 3) ??
    null
  const dark =
    colors
      .filter((c) => contrast(c, '#ffffff') >= 7)
      .sort((a, b) => luminance(a) - luminance(b))[0] ?? null
  const light =
    colors
      .filter((c) => luminance(c) > 0.85)
      .sort((a, b) => luminance(b) - luminance(a))[0] ?? null
  return { main, dark, light }
}

/** The store's main sign-up list (POP-AUTO-101: one clear rule, `mainList`). */
export function likelyList(lists: readonly PopupList[]): PopupList | null {
  return mainList(lists)
}

/**
 * Brand-aligned starter questions for a first-party data popup. Plain,
 * answerable in one tap, and useful for segments: who they shop for, what
 * they want to hear about, how they found the brand. The owner edits them.
 */
/** A style meant for first-party data starts with GROS's suggested questions. */
export function asksFirst(template: { category: string; tags: string[] }) {
  return (
    template.category.trim().toLowerCase() === 'questions' ||
    template.tags.some((t) => /question|quiz/i.test(t))
  )
}

export function suggestedQuestions(brandName: string): Question[] {
  const name = brandName.trim() || 'us'
  return [
    {
      text: 'Who are you shopping for today?',
      options: ['Myself', 'A gift', 'Both']
    },
    {
      text: `What would you like to hear about from ${name}?`.slice(0, 80),
      options: ['New arrivals', 'Deals and offers', 'Tips and guides']
    },
    {
      text: `How did you find ${name}?`.slice(0, 80),
      options: ['Social media', 'A friend', 'Search', 'An ad', 'Other']
    }
  ]
}

export function generateContent(
  template: CompiledTemplate,
  brand: BrandInputs,
  options: {
    /** A first-party data style: start with the suggested questions. */
    askFirst?: boolean
    /**
     * Which approved code: the most modest (library pictures, previews) or
     * the best one within the max discount (POP-AUTO-101, "Use this").
     */
    codeChoice?: 'modest' | 'best'
    /** POP-IMG-101: pictures other popups of the store already show. */
    usedImages?: readonly string[]
    /** POP-IMG-101: the vision ranking's order of clean photos, when it ran. */
    preferredImages?: readonly string[]
    now?: Date
  } = {}
): {
  content: PopupContent
  missing: Missing[]
} {
  const values: SlotValues = { ...slotDefaults }
  const sources: Partial<Record<SlotKey, ValueSource>> = {}
  const missing: Missing[] = []
  const set = <K extends SlotKey>(k: K, v: SlotValues[K], s: ValueSource) => {
    values[k] = v
    sources[k] = s
  }
  const name = brand.brandName.trim() || 'our store'
  const reveal =
    template.interaction.kind === 'reveal' ? template.interaction : null

  // Colours.
  const { main, dark, light } = pickColors(brand.colors)
  if (main) {
    set('primary', main, 'brand_kit')
    set(
      'onPrimary',
      contrast(main, '#ffffff') >= 4.5 ? '#ffffff' : '#111111',
      'brand_kit'
    )
  } else
    missing.push({
      field: 'primary',
      label: 'Brand colours',
      fix: { label: 'Add brand colours', href: '/brand' }
    })
  if (dark) set('text', dark, 'brand_kit')
  if (light && contrast(light, values.text) >= 7)
    set('surface', light, 'brand_kit')

  // Fonts.
  const heading =
    brand.fonts.find((f) => f.roles.includes('heading')) ?? brand.fonts[0]
  const body = brand.fonts.find((f) => f.roles.includes('body')) ?? heading
  const fontFaces: FontFace[] = []
  if (heading) {
    set('headingFont', heading.family, 'site_fonts')
    fontFaces.push(...heading.faces.slice(0, 2))
  }
  if (body) {
    set('bodyFont', body.family, 'site_fonts')
    if (body !== heading) fontFaces.push(...body.faces.slice(0, 2))
  }

  // Logo and picture.
  const logo = brand.logo ? safeImageUrl(brand.logo) : null
  if (logo) set('logo', logo, 'brand_logo')
  else
    missing.push({
      field: 'logo',
      label: 'Logo',
      fix: { label: 'Add your logo', href: '/brand/look' }
    })
  // POP-IMG-101: the right picture for this style: a checked clean photo,
  // else a safe fallback (a product's main image, a website lifestyle photo)
  // shown whole until it is checked; never a photo known to have words; a
  // different one from the store's other popups when it can.
  const photo = bestPopupPhoto(brand.photos, imageSlotOf(template), {
    used: new Set(options.usedImages ?? []),
    product: null,
    ...(options.preferredImages ? { preferred: options.preferredImages } : {})
  })
  const focus = photo?.focus ?? null
  if (photo) set('image', photo.url, 'photo_library')
  else
    missing.push({
      field: 'image',
      label: 'A photo with no words on it',
      fix: { label: 'Add a photo', href: '/brand' }
    })

  // Offer: the one the owner chose for a new visitor (POP-OFFER-202). Before
  // one is chosen, an approved code, never a new one: "Use this" offers the
  // best one within the max discount; other pictures the most modest.
  const pick = brand.newVisitor ?? { state: 'unset' as const }
  const best =
    pick.state !== 'unset'
      ? undefined
      : options.codeChoice === 'best'
        ? (bestCode(brand.codes, options.now) ?? undefined)
        : [...brand.codes].sort(
            (a, b) => a.percent - b.percent || a.code.localeCompare(b.code)
          )[0]
  const offer: PopupContent['offer'] =
    pick.state === 'offer'
      ? pick.offer
      : best
        ? codeOffer(best)
        : { mode: 'none' }
  /** A code the visitor enters; an offer can also need none. */
  const code = offerCode(offer)
  const gives = offer.mode !== 'none'
  if (!gives && template.boundSlots.includes('offerValue'))
    missing.push({
      field: 'offer',
      label: 'An offer for new visitors',
      fix: { label: 'Set offers', href: offersHref }
    })

  // Words: the brand's name in the style's own copy.
  if (reveal) {
    set(
      'heading',
      `Pick ${reveal.picks} cards to reveal your reward`,
      'brand_name'
    )
    set(
      'gameHint',
      `Choose any ${reveal.picks} of the ${reveal.cards} cards.`,
      'template_default'
    )
  } else set('heading', `Join the ${name} list`.slice(0, 80), 'brand_name')
  set(
    'body',
    `Join the ${name} email list for new arrivals and members-only news.`.slice(
      0,
      240
    ),
    'brand_name'
  )
  set(
    'signupHeading',
    code ? 'Where should we send your code?' : 'Where should we send it?',
    code ? 'offer' : 'template_default'
  )
  set(
    'successBody',
    code
      ? `We have received your sign-up. Use your code at checkout on ${name}.`.slice(
          0,
          300
        )
      : `We have received your sign-up to the ${name} list.`.slice(0, 300),
    'brand_name'
  )
  set(
    'consentText',
    `By signing up you agree to receive marketing emails from ${name}. You can unsubscribe at any time.`.slice(
      0,
      500
    ),
    'brand_name'
  )
  set(
    'smsConsentText',
    `Yes, send me marketing text messages from ${name}. Message frequency varies. Message and data rates may apply. Reply STOP to opt out.`.slice(
      0,
      500
    ),
    'brand_name'
  )
  const privacyUrl = safeLinkUrl(brand.privacyUrl ?? '')
  if (privacyUrl) set('privacyUrl', privacyUrl, 'site_privacy')
  else
    missing.push({
      field: 'privacyUrl',
      label: 'Privacy policy link',
      fix: { label: 'Add it below', href: '#privacyUrl' as Route }
    })

  const list = brand.listsPartial ? null : likelyList(brand.lists)
  if (!list)
    missing.push({
      field: 'list',
      label: 'The Klaviyo list sign-ups join',
      fix: { label: 'Choose it below', href: '#list' as Route }
    })
  const origin = brand.domain
    ? cleanOrigin(
        `https://${brand.domain.replace(/^https?:\/\//, '').replace(/\/.*$/, '')}`
      )
    : null
  if (!origin)
    missing.push({
      field: 'origins',
      label: 'Your website address',
      fix: { label: 'Add it below', href: '#origins' as Route }
    })

  const questions = options.askFirst
    ? (template.questions ?? suggestedQuestions(name))
    : []
  if (questions.length) {
    set(
      'heading',
      (gives
        ? `Answer ${questions.length} quick questions to unlock your reward`
        : `Help ${name} get to know you`
      ).slice(0, 80),
      'brand_name'
    )
    set(
      'body',
      `A few taps so we only send you what you care about${gives ? ', then your reward' : ''}.`.slice(
        0,
        240
      ),
      'brand_name'
    )
  }

  // POP-SPLIT-001: the style's own words, a page for the phone number, and
  // another clean photo beside it.
  const split = template.layout === 'split'
  if (split) {
    set('dismissLabel', splitDismiss(offer.mode === 'code'), 'template_default')
    set('emailLabel', 'Enter your email address', 'template_default')
    set(
      'submitLabel',
      gives ? 'Claim discount' : 'Sign me up',
      'template_default'
    )
    set('nextLabel', gives ? 'Claim offer' : 'Continue', 'template_default')
    set('smsConsentText', splitConsent(name), 'brand_name')
  }
  for (const [slot, words] of Object.entries(template.copy ?? {}))
    set(slot as TextSlot, words, 'template_default')
  // The first page speaks of the offer: without one it says what signing up
  // brings instead.
  if (
    split &&
    !gives &&
    !template.mystery &&
    template.interaction.kind !== 'reveal' &&
    !questions.length
  ) {
    set('heading', 'Welcome', 'template_default')
    set(
      'body',
      'New products and news, first in your inbox',
      'template_default'
    )
    set('nextLabel', 'Continue', 'template_default')
  }
  const second =
    split && photo
      ? bestPopupPhoto(
          brand.photos.filter((p) => p.url !== photo.url),
          imageSlotOf(template),
          { used: new Set(options.usedImages ?? []), product: null }
        )
      : null

  const base: PopupContent = {
    values,
    sources,
    offer,
    list,
    sms: { enabled: split },
    ...(second?.checked ? { phoneImage: { url: second.url } } : {}),
    display: defaultDisplay,
    origins: origin ? [origin] : [],
    fontFaces,
    questions,
    ...(photo && focus
      ? { imageFocus: { url: values.image, x: focus.x, y: focus.y } }
      : {}),
    ...(photo && !photo.checked
      ? { imageUnchecked: { url: values.image } }
      : {}),
    // The owner's default: the code reaches the visitor by email.
    ...(code ? { success: { showCode: false } } : {}),
    ...(brand.design ? { design: clampTokens(brand.design) } : {})
  }
  return {
    content: withOffers(base, brand, {
      needs: template.boundSlots.includes('offerValue'),
      now: options.now
    }),
    missing
  }
}

/** The fields a reset would change, so the owner sees them before confirming. */
export function resetChanges(
  current: PopupContent,
  fresh: PopupContent
): SlotKey[] {
  return (Object.keys(fresh.values) as SlotKey[]).filter(
    (k) => current.values[k] !== fresh.values[k]
  )
}

/** Brand-style reset never replaces current draft behavior or owner privacy. */
export function applyBrandStyle(
  current: PopupContent,
  fresh: PopupContent
): PopupContent {
  const sources = { ...fresh.sources }
  if (current.sources.privacyUrl)
    sources.privacyUrl = current.sources.privacyUrl
  else delete sources.privacyUrl
  // POP-FROM-001: a first page with the email field on it keeps its words;
  // the general sign-up line belongs to a later page.
  const opening = opensOnEmail(current)
    ? {
        signupHeading: current.values.signupHeading,
        signupBody: current.values.signupBody
      }
    : {}
  if (opensOnEmail(current)) {
    for (const slot of ['signupHeading', 'signupBody'] as const)
      if (current.sources[slot]) sources[slot] = current.sources[slot]
      else delete sources[slot]
  }
  return {
    ...current,
    values: {
      ...fresh.values,
      ...opening,
      privacyUrl: current.values.privacyUrl
    },
    sources,
    fontFaces: fresh.fontFaces,
    design: fresh.design
  }
}
