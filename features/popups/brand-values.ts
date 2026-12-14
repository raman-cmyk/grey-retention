import type { Route } from 'next'
import { clampTokens, type SiteTokens } from '@/features/design-engine/tokens'
import type { CompiledTemplate } from './compile'
import {
  cleanPhoto,
  photoFocus,
  pickPopupPhoto,
  type PhotoCheck
} from './photo-check'
import {
  cleanOrigin,
  defaultDisplay,
  type PopupContent,
  type PopupList,
  type Question,
  type ValueSource
} from './content'
import type { FontFace } from './render'
import { bestCode, mainList } from './autosetup'
import {
  normalHex,
  safeImageUrl,
  safeLinkUrl,
  slotDefaults,
  type SlotKey,
  type SlotValues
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
  /** With its one-time check (POP-FIX-105); unchecked photos are never used. */
  photos: {
    url: string
    kind: 'product' | 'lifestyle'
    /** Its description (untrusted text), when the library has one. */
    alt?: string | null
    check?: PhotoCheck | null
  }[]
  /** Library photos still waiting for their one-time check (POP-FIX-105). */
  photosChecking?: number
  /** Approved codes: active, unexpired and within the max discount. */
  codes: {
    id: string
    code: string
    percent: number
    expiresAt?: string | null
  }[]
  maxDiscountPercent: number | null
  lists: PopupList[]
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
 * POP-FIX-105: a popup made while its brand's photos were still being
 * checked has no picture. Once a clean photo is checked, it fills that
 * untouched blank when the editor opens (it joins the next save, like the
 * privacy link). A picture the owner removed (`owner` source) stays removed,
 * and a popup that has a picture keeps it.
 */
export function prefillPhoto(
  content: PopupContent,
  photos: BrandInputs['photos']
): PopupContent {
  if (content.values.image || content.sources.image === 'owner') return content
  const photo = pickPopupPhoto(photos.filter((p) => safeImageUrl(p.url)))
  const url = photo ? safeImageUrl(photo.url) : null
  if (!photo || !url) return content
  const focus = photoFocus(photo.check)
  const next: PopupContent = {
    ...content,
    values: { ...content.values, image: url },
    sources: { ...content.sources, image: 'photo_library' }
  }
  if (focus) next.imageFocus = { url, x: focus.x, y: focus.y }
  else delete next.imageFocus
  return next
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

const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
}
export const contrast = (a: string, b: string) => {
  const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m)
  return (x! + 0.05) / (y! + 0.05)
}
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
      fix: { label: 'Add your logo', href: '/brand/assets' }
    })
  // Only a checked photo with no words, badges or watermark: a clean
  // lifestyle photo, else a clean product photo, else none (never a bad one).
  const photo = pickPopupPhoto(brand.photos.filter((p) => safeImageUrl(p.url)))
  const focus = photo ? photoFocus(photo.check) : null
  if (photo) set('image', safeImageUrl(photo.url)!, 'photo_library')
  else
    missing.push(
      // Not "Add a photo" while the brand's photos are still being checked:
      // a clean one is filled in when the editor next opens (`prefillPhoto`).
      brand.photosChecking
        ? {
            field: 'image',
            label: 'A photo (your photos are still being checked)',
            fix: { label: 'Open Brand', href: '/brand' }
          }
        : {
            field: 'image',
            label: 'A photo with no words on it',
            fix: { label: 'Add a photo', href: '/brand' }
          }
    )

  // Offer: an approved code, never a new one. "Use this" offers the best
  // one within the max discount; other pictures the most modest.
  const code =
    options.codeChoice === 'best'
      ? (bestCode(brand.codes, options.now) ?? undefined)
      : [...brand.codes].sort(
          (a, b) => a.percent - b.percent || a.code.localeCompare(b.code)
        )[0]
  const offer: PopupContent['offer'] = code
    ? { mode: 'code', codeId: code.id, code: code.code, percent: code.percent }
    : { mode: 'none' }
  if (!code && template.boundSlots.includes('offerValue'))
    missing.push({
      field: 'offer',
      label:
        brand.maxDiscountPercent == null
          ? 'An approved offer (no max discount is set yet)'
          : 'An approved offer (no active discount code within your max discount)',
      fix: { label: 'Set offers', href: '/settings' }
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

  const list = likelyList(brand.lists)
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

  const questions = options.askFirst ? suggestedQuestions(name) : []
  if (questions.length) {
    set(
      'heading',
      (code
        ? `Answer ${questions.length} quick questions to unlock your reward`
        : `Help ${name} get to know you`
      ).slice(0, 80),
      'brand_name'
    )
    set(
      'body',
      `A few taps so we only send you what you care about${code ? ', then your reward' : ''}.`.slice(
        0,
        240
      ),
      'brand_name'
    )
  }

  return {
    content: {
      values,
      sources,
      offer,
      list,
      sms: { enabled: false },
      display: defaultDisplay,
      origins: origin ? [origin] : [],
      fontFaces,
      questions,
      ...(photo && focus
        ? { imageFocus: { url: values.image, x: focus.x, y: focus.y } }
        : {}),
      // The owner's default: the code reaches the visitor by email.
      ...(code ? { success: { showCode: false } } : {}),
      ...(brand.design ? { design: clampTokens(brand.design) } : {})
    },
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
  return {
    ...current,
    values: { ...fresh.values, privacyUrl: current.values.privacyUrl },
    sources,
    fontFaces: fresh.fontFaces,
    design: fresh.design
  }
}
