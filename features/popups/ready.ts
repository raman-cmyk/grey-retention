import type { Route } from 'next'
import { prefillPrivacy } from './brand-values'
import { mainList, popupListName, type OfferCode } from './autosetup'
import {
  approvedOfferIds,
  lostNewVisitorOffer,
  withOffers,
  type NewVisitor
} from './offer-pick'
import { publishBlockers } from './build'
import { shopperGroups, type ShopperOffer } from '@/features/offers/plan'
import type { CompiledTemplate } from './compile'
import {
  cleanOrigin,
  offerCode,
  offerLabel,
  sendsCodeByEmail,
  type PopupContent,
  type PopupGroup,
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
import { klaviyoMissing } from '@/features/needs/missing'
import type { NeedKey } from '@/features/needs/registry'
import type { WelcomeState } from './welcome-email'
import { editorLink } from './editor-link'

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
  /** Offers that are not a percent, and what a new visitor gets. */
  offers?: readonly ShopperOffer[]
  newVisitor?: NewVisitor
  /** What the other groups of shoppers get. */
  groups?: readonly PopupGroup[]
  maxDiscountPercent: number | null
  lists: readonly PopupList[]
  listsAreSample: boolean
  listsError: string | null
  /** The account has more lists than these: GROS then never picks or makes one. */
  listsPartial: boolean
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
  /** Live exactly as saved: it keeps the offer shoppers already see. */
  live?: boolean
  /** POP-IMG-101: pictures the store's other popups show. */
  usedImages?: readonly string[]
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
 * Fills what GROS can by itself, never anything the owner chose for this
 * popup: the new visitor's offer and what other
 * shoppers get (`withOffers`), the main sign-up list when it has none, the
 * store's website, and the privacy link found on it.
 */
export function autoFill(input: ReadyInputs, now = new Date()): AutoFill {
  let content = input.content
  const changed: AutoFill['changed'] = []
  const offered = withOffers(content, input, {
    needs: needsDiscount(input.template),
    live: input.live,
    now
  })
  if (offered !== content) {
    content = offered
    changed.push('offer')
  }
  const realLists = !input.listsAreSample && !input.listsError
  let createList = false
  if (realLists && !input.lists.some((l) => l.id === content.list?.id)) {
    // Not every list was read: a better one, or GROS's own, may be missing.
    const main = input.listsPartial ? null : mainList(input.lists)
    if (main) {
      content = { ...content, list: main }
      changed.push('list')
    } else if (!input.listsPartial) createList = true
    else if (content.list) {
      content = { ...content, list: null }
      changed.push('list')
    }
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

const groupName = (key: PopupGroup['group']) =>
  shopperGroups.find((g) => g.key === key)!.name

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
    /** What other groups of shoppers get instead (POP-OFFER-202). */
    | 'groups'
    | 'list'
    | 'shows'
    | 'welcome'
    | 'fits'
    | 'photo'
    | 'logo'
    | 'fonts'
    | 'privacy'
    /** The words a visitor agrees to. */
    | 'consent'
    /** Nobody would see it. */
    | 'nobody'
  label: string
  value: string
  state: CheckState
  fix?: { label: string; href: Route }
  /** ONB-203: the need this waits for, in the registry's words. */
  need?: NeedKey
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
  // Each fix opens the editor on exactly the thing to change.
  const edit = (part: 'offer' | 'look' | 'rules', field: string) =>
    editorLink(input.popupId, { part, field })
  const items: ReadyItem[] = []

  // Offer.
  const offer = content.offer
  if (offer.mode !== 'none')
    items.push({
      id: 'offer',
      label: 'Offer',
      value: `${offerLabel(offer)} (${offerCode(offer) ?? 'no code needed'})`,
      state: 'ok'
    })
  else if (needsDiscount(input.template) || lostNewVisitorOffer(offer, input))
    items.push({
      id: 'offer',
      label: 'Offer',
      value: lostNewVisitorOffer(offer, input)
        ? 'It has ended, is above your limit, or does not work in your store'
        : 'Choose what new visitors get',
      state: 'fix',
      fix: { label: 'Choose the offer', href: edit('offer', 'offer') }
    })
  else
    items.push({
      id: 'offer',
      label: 'Offer',
      value: 'No offer: a simple sign-up',
      state: 'ok'
    })
  if (content.groups?.length)
    items.push({
      id: 'groups',
      label: 'Other shoppers',
      value: content.groups
        .map((g) => `${groupName(g.group)}: ${offerLabel(g.offer)}`)
        .join(' · '),
      state: 'ok'
    })

  // List.
  if (input.listsAreSample || input.listsError) {
    const klaviyo = klaviyoMissing()
    items.push({
      id: 'list',
      state: 'fix',
      // Lists that could not be read just now are no proof it is
      // disconnected (KLV-LIVE-001): say what went wrong instead.
      ...(input.listsAreSample
        ? {
            label: klaviyo.label,
            value: klaviyo.detail,
            fix: klaviyo.fix!,
            need: 'klaviyo' as const
          }
        : {
            label: 'Klaviyo lists',
            value: input.listsError ?? 'Your Klaviyo lists could not be read',
            fix: { ...klaviyo.fix!, label: 'Check Klaviyo' }
          })
    })
  } else if (fill.createList)
    items.push({
      id: 'list',
      label: 'Sign-ups go to',
      value: `A new Klaviyo list, “${popupListName}”, made when you go live`,
      state: 'ok'
    })
  else if (!content.list && input.listsPartial)
    items.push({
      id: 'list',
      label: 'Sign-ups go to',
      value: 'Choose the Klaviyo list that sign-ups join',
      state: 'fix',
      fix: { label: 'Choose the list', href: edit('rules', 'list') }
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
          label: 'Website',
          value: 'Your store’s address is missing',
          state: 'fix',
          fix: { label: 'Add your website', href: edit('rules', 'origins') }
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
            fix: { label: 'Choose another photo', href: edit('look', 'image') }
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
                  'Your product photo, shown whole until GROS has checked it for words',
                state: 'note'
              }
            : check
              ? {
                  id: 'photo',
                  label: 'Photo',
                  value: 'This photo has words or badges on it',
                  state: 'fix',
                  fix: {
                    label: 'Choose another photo',
                    href: edit('look', 'image')
                  }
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
      fix: { label: 'Change the logo', href: edit('look', 'logo') }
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
          fix: {
            label: 'Check your privacy link',
            href: edit('rules', 'privacyUrl')
          }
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
            value: 'None found on your website',
            state: 'fix',
            fix: {
              label: 'Add your privacy link',
              href: edit('rules', 'privacyUrl')
            }
          }
  )
  return withBlockers(items, input, fill)
}

/** Which line, and which part of the editor, each stop belongs to. */
const stops: Record<
  string,
  { id: ReadyItem['id']; label: string; fix: string; part: 'offer' | 'rules' }
> = {
  offer: {
    id: 'offer',
    label: 'Offer',
    fix: 'Choose the offer',
    part: 'offer'
  },
  consentText: {
    id: 'consent',
    label: 'Consent words',
    fix: 'Add the words',
    part: 'rules'
  },
  smsConsentText: {
    id: 'consent',
    label: 'Consent words',
    fix: 'Add the words',
    part: 'rules'
  },
  display: {
    id: 'nobody',
    label: 'Who sees it',
    fix: 'Choose who',
    part: 'rules'
  }
}

/**
 * What the editor's own checks would still refuse is said here too, with
 * its fix, so the button does not end in a refusal nobody saw coming.
 */
function withBlockers(
  items: ReadyItem[],
  input: ReadyInputs,
  fill: AutoFill
): ReadyItem[] {
  let out = items
  const approved = approvedOfferIds({
    codes: input.codes,
    offers: input.offers
  })
  for (const b of publishBlockers(input.template, fill.content, approved)) {
    const stop = stops[b.field]
    if (!stop || out.some((i) => i.id === stop.id && i.state === 'fix'))
      continue
    out = [
      ...out.filter((i) => i.id !== stop.id),
      {
        id: stop.id,
        label: stop.label,
        value: b.message,
        state: 'fix',
        fix: {
          label: stop.fix,
          href: editorLink(input.popupId, { part: stop.part, field: b.field })
        }
      }
    ]
  }
  return out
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
      // The brand's own flow is never touched (POP-UX-201): it stays on.
      if (welcome.live)
        return {
          ...base,
          value: `Your own “${welcome.name}” stays on. The popup shows the code on screen, so nobody misses it.`,
          state: 'ok'
        }
      return {
        ...base,
        value: `Your list’s own email (“${welcome.name}”) may not send this code, so the popup shows the code on screen.`,
        state: 'note',
        action: 'make_welcome'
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
    return 'The popup’s photo does not load. Choose another photo.'
  if (p.logo === 'broken')
    return 'Your logo does not load. Choose another logo.'
  if (p.privacy === 'broken')
    return 'Your privacy policy link does not open. Check the link.'
  return null
}

/** Go live waits for every fix (a `checking` fit does not block it). */
export function canGoLive(items: readonly ReadyItem[]) {
  return items.every((i) => i.state !== 'fix')
}
