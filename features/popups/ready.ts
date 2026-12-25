import type { Route } from 'next'
import { prefillPrivacy } from './brand-values'
import { bestCode, mainList, popupListName, type OfferCode } from './autosetup'
import type { CompiledTemplate } from './compile'
import {
  cleanOrigin,
  sendsCodeByEmail,
  type PopupContent,
  type PopupList
} from './content'
import { cleanPhoto } from './photo-check'
import {
  imageSlotOf,
  refreshPhoto,
  uncheckedImage,
  type PhotoCandidate
} from './photo-pick'
import type { Preflight } from './preflight'
import type { WelcomeState } from './welcome-email'

/**
 * POP-AUTO-101: the "Ready to go live" screen's rules. `autoFill` fills
 * what GROS can fill by itself (offer, list, website, privacy link) and
 * `readyChecklist` says, in plain words, what GROS set up and the one fix
 * for anything that is not ready. Pure: the server reads the inputs.
 */

export type ReadyInputs = {
  popupId: string
  template: CompiledTemplate
  content: PopupContent
  /** Approved codes: active, unexpired, within the max discount. */
  codes: readonly OfferCode[]
  maxDiscountPercent: number | null
  lists: readonly PopupList[]
  listsAreSample: boolean
  listsError: string | null
  /** The store's website host from its brand profile ("shop.example.com"). */
  domain: string | null
  /** The privacy policy link found on the store's website. */
  privacyUrl?: string | null
  /** The brand's photos with their one-time check (POP-FIX-105). */
  photos: readonly PhotoCandidate[]
  /** The automatic checks (POP-AUTO-102), when they ran. */
  preflight?: Preflight | null
  /** Where the welcome email stands (POP-AUTO-102), when it was read. */
  welcome?: WelcomeState | null
  /** POP-IMG-101: pictures the store's other popups show. */
  usedImages?: readonly string[]
  /**
   * POP-IMG-102: a vision model checks photos for words; without one the
   * Photo line says so instead of promising a check.
   */
  visionReady?: boolean
  /** POP-IMG-102: only the practice check runs (fake AI provider). */
  visionPractice?: boolean
}

export type AutoFill = {
  content: PopupContent
  /** No sign-up list was found: GROS makes "Popup sign-ups" at go-live. */
  createList: boolean
  /** What changed, for the server's log (never shown as a diff). */
  changed: ('offer' | 'list' | 'origins' | 'privacyUrl' | 'image')[]
}

/** The store's website as a popup origin, from its brand profile domain. */
export function siteOrigin(domain: string | null): string | null {
  if (!domain) return null
  return cleanOrigin(
    `https://${domain.replace(/^https?:\/\//, '').replace(/\/.*$/, '')}`
  )
}

/** Does this style need a discount to show (cards, reward line)? */
export function needsDiscount(template: CompiledTemplate) {
  return template.boundSlots.includes('offerValue')
}

/**
 * Fills what GROS can by itself, never anything the owner chose: an
 * approved code (the best within the max discount) when the popup has no
 * usable one, the main sign-up list when it has none, the store's website,
 * and the privacy link found on it.
 */
export function autoFill(input: ReadyInputs, now = new Date()): AutoFill {
  let content = input.content
  const changed: AutoFill['changed'] = []
  const approved = new Set(input.codes.map((c) => c.id))
  const offer = content.offer
  const usable = offer.mode === 'code' && approved.has(offer.codeId)
  if (!usable && (offer.mode === 'code' || needsDiscount(input.template))) {
    const best = bestCode(input.codes, now)
    content = {
      ...content,
      offer: best
        ? {
            mode: 'code',
            codeId: best.id,
            code: best.code,
            percent: best.percent
          }
        : { mode: 'none' }
    }
    changed.push('offer')
  }
  const realLists = !input.listsAreSample && !input.listsError
  let createList = false
  if (realLists && !input.lists.some((l) => l.id === content.list?.id)) {
    const main = mainList(input.lists)
    if (main) {
      content = { ...content, list: main }
      changed.push('list')
    } else createList = true
  }
  const origin = siteOrigin(input.domain)
  if (content.origins.length === 0 && origin) {
    content = { ...content, origins: [origin] }
    changed.push('origins')
  }
  const withPrivacy = prefillPrivacy(content, input.privacyUrl)
  if (withPrivacy !== content) {
    content = withPrivacy
    changed.push('privacyUrl')
  }
  // POP-IMG-101: a picture for a popup with none, and GROS's unchecked
  // fallback swapped when a check found words (never the owner's own).
  const withPhoto = refreshPhoto(
    content,
    input.photos,
    imageSlotOf(input.template),
    { used: new Set(input.usedImages ?? []) }
  )
  if (withPhoto !== content) {
    content = withPhoto
    changed.push('image')
  }
  return { content, createList, changed }
}

export type CheckState =
  /** Set up: a ✓ and its plain value. */
  | 'ok'
  /** Not ready: one clear fix beside it; Go live waits for it. */
  | 'fix'
  /** Worth knowing, does not stop going live. */
  | 'note'
  /** Being checked on this screen (the fit). */
  | 'checking'

export type ReadyItem = {
  id:
    | 'offer'
    | 'list'
    | 'shows'
    | 'welcome'
    | 'fits'
    | 'photo'
    | 'logo'
    | 'fonts'
    | 'privacy'
  label: string
  value: string
  state: CheckState
  fix?: { label: string; href: Route }
  /**
   * A one-click action beside the item: the owner's Turn on, or Make the
   * welcome email (owner or admin).
   */
  action?: 'turn_on_welcome' | 'make_welcome'
}

const hostOf = (origin: string) => origin.replace(/^https?:\/\//, '')

/** "Shows on: shop.example.com, not on cart or checkout". */
export function showsOnWords(content: PopupContent): string {
  const hosts = content.origins.map(hostOf)
  const exclude = content.display.exclude
  const not = [
    exclude.some((p) => p.startsWith('/cart')) ? 'cart' : null,
    exclude.some((p) => p.startsWith('/checkout')) ? 'checkout' : null,
    exclude.some((p) => p.startsWith('/account')) ? 'account pages' : null
  ].filter(Boolean) as string[]
  const tail = not.length
    ? `, not on ${not.length > 1 ? `${not.slice(0, -1).join(', ')} or ${not.at(-1)}` : not[0]}`
    : ''
  return `${hosts.join(', ')}${tail}`
}

/**
 * The checklist, after `autoFill`: what GROS set up, each with a plain
 * value, and for anything not ready the one fix. `fits` starts as
 * `checking`: the screen measures the popup at desktop and phone size.
 */
export function readyChecklist(
  input: ReadyInputs,
  fill: AutoFill = autoFill(input)
): ReadyItem[] {
  const { content } = fill
  const edit = `/popups/${input.popupId}` as Route
  const items: ReadyItem[] = []

  // Offer.
  const offer = content.offer
  if (offer.mode === 'code')
    items.push({
      id: 'offer',
      label: 'Offer',
      value: `${offer.percent}% off (${offer.code})`,
      state: 'ok'
    })
  else if (needsDiscount(input.template))
    items.push({
      id: 'offer',
      label: 'Offer',
      value:
        input.maxDiscountPercent == null
          ? 'This popup shows a discount. Set your max discount and add a discount code.'
          : 'This popup shows a discount. Add a discount code within your max discount.',
      state: 'fix',
      fix: { label: 'Add a discount code', href: '/settings' }
    })
  else
    items.push({
      id: 'offer',
      label: 'Offer',
      value: 'No discount: a simple sign-up',
      state: 'ok'
    })

  // List.
  if (input.listsAreSample || input.listsError)
    items.push({
      id: 'list',
      label: 'Sign-ups go to',
      value: input.listsAreSample
        ? 'Connect your Klaviyo account first'
        : (input.listsError ?? 'Your Klaviyo lists could not be read'),
      state: 'fix',
      fix: { label: 'Connect Klaviyo', href: '/connections' }
    })
  else if (fill.createList)
    items.push({
      id: 'list',
      label: 'Sign-ups go to',
      value: `A new Klaviyo list, “${popupListName}”, made when you go live`,
      state: 'ok'
    })
  else
    items.push({
      id: 'list',
      label: 'Sign-ups go to',
      value: content.list?.name ?? popupListName,
      state: 'ok'
    })

  // Where it shows.
  items.push(
    content.origins.length
      ? {
          id: 'shows',
          label: 'Shows on',
          value: showsOnWords(content),
          state: 'ok'
        }
      : {
          id: 'shows',
          label: 'Shows on',
          value: 'Your website address is missing',
          state: 'fix',
          fix: { label: 'Add your website', href: '/brand' }
        }
  )

  // How the code reaches the visitor (owner decision 2).
  if (sendsCodeByEmail(content)) items.push(welcomeItem(input.welcome))

  items.push({
    id: 'fits',
    label: 'Fits desktop and phone',
    value: 'Checking…',
    state: 'checking'
  })

  // Photo.
  const image = content.values.image
  if (!image)
    items.push({
      id: 'photo',
      label: 'Photo',
      value: 'No photo: the popup shows without one',
      state: 'ok'
    })
  else {
    const check = input.photos.find((p) => p.url === image)?.check
    items.push(
      input.preflight?.image === 'broken'
        ? {
            id: 'photo',
            label: 'Photo',
            value: 'This photo does not load',
            state: 'fix',
            fix: { label: 'Choose another photo', href: edit }
          }
        : check && cleanPhoto(check)
          ? {
              id: 'photo',
              label: 'Photo has no text',
              value: 'Checked',
              state: 'ok'
            }
          : uncheckedImage(content)
            ? {
                id: 'photo',
                label: 'Photo',
                value:
                  input.visionReady === false
                    ? input.visionPractice
                      ? 'Your product photo, shown whole. Only a practice check runs here: no AI is connected.'
                      : 'Your product photo, shown whole. Photos are checked by AI once it’s connected.'
                    : 'Your product photo, shown whole until GROS has checked it for words',
                state: 'note'
              }
            : check
              ? {
                  id: 'photo',
                  label: 'Photo',
                  value: 'This photo has words or badges on it',
                  state: 'fix',
                  fix: { label: 'Choose another photo', href: edit }
                }
              : {
                  id: 'photo',
                  label: 'Photo',
                  value: 'Your own photo (not from your photo library)',
                  state: 'note'
                }
    )
  }

  if (input.preflight?.logo === 'broken')
    items.push({
      id: 'logo',
      label: 'Logo',
      value: 'Your logo does not load',
      state: 'fix',
      fix: { label: 'Add your logo', href: '/brand/assets' }
    })
  if (input.preflight?.fonts === 'fallback')
    items.push({
      id: 'fonts',
      label: 'Brand font',
      value: 'Your brand font did not load, so the popup uses a standard font',
      state: 'note'
    })

  // Privacy link.
  const privacy = content.values.privacyUrl
  items.push(
    privacy && input.preflight?.privacy === 'broken'
      ? {
          id: 'privacy',
          label: 'Privacy link',
          value: `${privacy.replace(/^https?:\/\//, '')} does not open`,
          state: 'fix',
          fix: { label: 'Check your privacy link', href: edit }
        }
      : privacy
        ? {
            id: 'privacy',
            label: 'Privacy link',
            value: privacy.replace(/^https?:\/\//, ''),
            state: 'ok'
          }
        : {
            id: 'privacy',
            label: 'Privacy link',
            value: 'No privacy policy link was found on your website',
            state: 'fix',
            fix: { label: 'Add your privacy link', href: edit }
          }
  )
  return items
}

/**
 * The welcome email line, from where it stands in Klaviyo. Never a stop:
 * until GROS's welcome email for this code is on, the popup shows the code
 * on screen, and the line says so.
 */
export function welcomeItem(
  welcome: WelcomeState | null | undefined
): ReadyItem {
  const base = { id: 'welcome' as const, label: 'Welcome email' }
  const onScreen = 'Until then, the popup shows the code on screen.'
  switch (welcome?.state) {
    case 'live':
      return {
        ...base,
        value: `On: “${welcome.name}” sends the code. Visitors see “Check your inbox”.`,
        state: 'ok'
      }
    case 'draft':
      return {
        ...base,
        value: `Made as a draft in Klaviyo. Turn it on and the popup says “Check your inbox”. ${onScreen}`,
        state: 'note',
        action: 'turn_on_welcome'
      }
    case 'off':
      return {
        ...base,
        value: `Your welcome email “${welcome.name}” is off in Klaviyo. ${onScreen}`,
        state: 'note',
        action: 'turn_on_welcome'
      }
    case 'needs_update':
      return {
        ...base,
        value: `Your welcome email sends ${welcome.oldCode}, not this popup’s code. GROS can make one for the new code. ${onScreen}`,
        state: 'note',
        action: 'make_welcome'
      }
    case 'other':
      return {
        ...base,
        value: `Your list’s own email (“${welcome.name}”) may not send this code, so the popup shows the code on screen.`,
        state: 'note',
        ...(welcome.live ? {} : { action: 'make_welcome' as const })
      }
    case 'missing':
      return {
        ...base,
        value: `No welcome email yet. GROS can make one as a draft in Klaviyo. ${onScreen}`,
        state: 'note',
        action: 'make_welcome'
      }
    case 'creating':
      return {
        ...base,
        value: `GROS is making your welcome email. ${onScreen}`,
        state: 'note'
      }
    case 'failed':
      return {
        ...base,
        value: `${welcome.note} The popup shows the code on screen.`,
        state: 'note',
        action: 'make_welcome'
      }
    case 'unknown':
      return {
        ...base,
        value: `${welcome.note} The popup shows the code on screen.`,
        state: 'note'
      }
    default:
      return {
        ...base,
        value: 'The popup shows the code on screen.',
        state: 'note'
      }
  }
}

/**
 * What the server's preflight stops for (POP-AUTO-102), in the owner's
 * words; null when the popup may go live. A font that does not load is no
 * stop: the popup falls back to a standard font.
 */
export function preflightStops(p: Preflight): string | null {
  if (p.image === 'broken')
    return 'The popup’s photo does not load. Choose another photo (Change something).'
  if (p.logo === 'broken')
    return 'Your logo does not load. Add your logo again in Brand assets.'
  if (p.privacy === 'broken')
    return 'Your privacy policy link does not open. Check the link (Change something).'
  return null
}

/** Go live waits for every fix (a `checking` fit does not block it). */
export function canGoLive(items: readonly ReadyItem[]) {
  return items.every((i) => i.state !== 'fix')
}
