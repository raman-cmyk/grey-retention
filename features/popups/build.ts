import { shownTo, shownToNobody } from './audience'
import type { CompiledTemplate } from './compile'
import {
  offerCode,
  offerLabel,
  offerSlotValues,
  popupPresentationCopy,
  sendsCodeByEmail,
  showsSuccessCode,
  splitPresentationCopy,
  type PopupContent
} from './content'
import { greetedOf, visitorContent } from './visitors'
import { editable, editMap } from './edit-map'
import { offerIdOf } from './offer-pick'
import { popupDocument, popupMarkup, popupStyles } from './render'

/**
 * POP-001: one brand popup, ready for a frame. Shared by the owner's
 * preview (as they type), publishing and the storefront embed.
 */

export type Blocker = { field: string; message: string }

/** Does this popup claim a discount anywhere (cards, reward line, success)? */
export function claimsDiscount(
  template: CompiledTemplate,
  content: PopupContent
) {
  return (
    content.offer.mode !== 'none' || template.boundSlots.includes('offerValue')
  )
}

/** What stops publishing, in the owner's words. Empty when it can go live. */
export function publishBlockers(
  template: CompiledTemplate,
  content: PopupContent,
  /** The codes and offers the store may give now (`approvedOfferIds`). */
  approvedIds: ReadonlySet<string>
): Blocker[] {
  const out: Blocker[] = []
  if (
    content.offer.mode === 'none' &&
    template.boundSlots.includes('offerValue')
  )
    out.push({
      field: 'offer',
      message:
        'This style shows a discount on its cards. Choose one of your approved offers before publishing.'
    })
  const offerIds = [
    offerIdOf(content.offer),
    ...(content.groups ?? []).map((g) => offerIdOf(g.offer))
  ]
  if (offerIds.some((id) => id !== null && !approvedIds.has(id)))
    out.push({
      field: 'offer',
      message:
        'The chosen offer has ended, is above your limit, or does not work in your store. Choose another offer.'
    })
  if (content.origins.length === 0)
    out.push({
      field: 'origins',
      message: 'Add the website address where this popup may appear.'
    })
  if (shownToNobody(content.display))
    out.push({
      field: 'display',
      message: 'Choose who sees this popup.'
    })
  if (!content.list)
    out.push({
      field: 'list',
      message: 'Choose the Klaviyo list sign-ups should join.'
    })
  if (!content.values.privacyUrl)
    out.push({
      field: 'privacyUrl',
      message: 'Add a link to your privacy policy.'
    })
  if (!content.values.consentText)
    out.push({
      field: 'consentText',
      message: 'Add the consent wording visitors agree to.'
    })
  if (content.sms.enabled && !content.values.smsConsentText)
    out.push({
      field: 'smsConsentText',
      message: 'SMS sign-up needs its own consent wording.'
    })
  return out
}

export function buildPopup(
  template: CompiledTemplate,
  content: PopupContent,
  options: {
    brandName: string
    mode: 'preview' | 'live'
    /** The editor's own preview: its words and pictures can be clicked. */
    editable?: boolean
  }
) {
  const values = {
    ...content.values,
    ...offerSlotValues(content.offer),
    ...(template.layout === 'split'
      ? splitPresentationCopy(content, options.brandName)
      : popupPresentationCopy(content))
  }
  const label = offerLabel(content.offer)
  const renderOptions = {
    brandName: options.brandName,
    offer: label ? { label: `Your reward: ${label}` } : null,
    placeholder:
      content.offer.mode === 'none' &&
      template.boundSlots.includes('offerValue'),
    sms: content.sms.enabled,
    fontFaces: content.fontFaces,
    design: content.design,
    questions: content.questions,
    // An offer with no code has nothing to show.
    showCode:
      showsSuccessCode(content) &&
      (content.offer.mode === 'none' || offerCode(content.offer) !== null),
    doneLabel:
      template.layout === 'split'
        ? sendsCodeByEmail(content)
          ? 'Check your email'
          : 'Start shopping'
        : sendsCodeByEmail(content)
          ? 'Keep shopping'
          : 'Close',
    reward: label,
    emailsCode: sendsCodeByEmail(content),
    look: content.look ?? null,
    phoneImage:
      content.phoneImage && content.phoneImage.url !== values.image
        ? content.phoneImage.url
        : null,
    // A focus belongs to the picture it was found for, never a replacement.
    imageFocus:
      content.imageFocus && content.imageFocus.url === values.image
        ? { x: content.imageFocus.x, y: content.imageFocus.y }
        : null,
    // POP-IMG-101: a picture not checked yet is shown whole, never cropped.
    imageWhole: !!values.image && content.imageUnchecked?.url === values.image,
    mode: options.mode
  }
  const plain = {
    markup: popupMarkup(template, values, renderOptions),
    styles: popupStyles(template, values, renderOptions)
  }
  const { markup, styles } =
    options.editable && options.mode === 'preview'
      ? editable(plain, editMap(template, content))
      : plain
  // Shown beside the preview, never inside the popup's own design.
  const note =
    options.mode !== 'preview'
      ? null
      : renderOptions.placeholder
        ? 'Preview: no approved offer yet, so the reward is a placeholder'
        : 'Preview: nothing is sent'
  return { markup, styles, note, document: popupDocument(markup, styles) }
}

/** The saved offer behind a popup's claim, as publishing checks it. */
const rewardOf = (offer: PopupContent['offer']) =>
  offer.mode === 'code'
    ? {
        codeId: offer.codeId,
        code: offer.code,
        percent: offer.percent,
        label: offerLabel(offer)
      }
    : offer.mode === 'offer'
      ? {
          offerId: offer.offerId,
          code: offer.code,
          percent: null,
          label: offer.label
        }
      : null

/**
 * What publishing stores and the storefront reads: the live markup and
 * styles (the runtime is added when the frame is served), the display
 * rules and allowed websites, and the server-only parts (the reward code,
 * which a visitor sees only after signing up, and the Klaviyo list).
 */
export function publishPayload(
  template: CompiledTemplate,
  content: PopupContent,
  brandName: string
) {
  const live = buildPopup(template, content, { brandName, mode: 'live' })
  const offer = content.offer
  // POP-VISIT-301: the same popup and offer, with this visitor's headline.
  // A style that shows no headline has nothing to change.
  const versions = Object.fromEntries(
    greetedOf(content).flatMap((visitor) => {
      if (!shownTo(content.display, visitor)) return []
      const { markup, styles } = buildPopup(
        template,
        visitorContent(content, visitor),
        { brandName, mode: 'live' }
      )
      return markup === live.markup ? [] : [[visitor, { markup, styles }]]
    })
  )
  return {
    markup: live.markup,
    styles: live.styles,
    display: content.display,
    origins: content.origins,
    claimsDiscount: claimsDiscount(template, content),
    reward: rewardOf(offer),
    // The owner picked this offer for this popup alone.
    ...(offer.picked ? { oneOffer: true } : {}),
    // What other shoppers see instead (POP-OFFER-202).
    ...(content.groups?.length
      ? {
          groups: Object.fromEntries(
            content.groups.map((g) => {
              const own = visitorContent(content, g.group)
              const version = buildPopup(template, own, {
                brandName,
                mode: 'live'
              })
              return [
                g.group,
                {
                  markup: version.markup,
                  styles: version.styles,
                  reward: rewardOf(g.offer),
                  success: { showCode: showsSuccessCode(own) },
                  teaserLabel: own.values.teaserLabel,
                  ...(g.over !== null ? { over: g.over } : {})
                }
              ]
            })
          )
        }
      : {}),
    ...(Object.keys(versions).length ? { versions } : {}),
    list: content.list,
    sms: { enabled: content.sms.enabled },
    success: { showCode: showsSuccessCode(content) },
    privacyUrl: content.values.privacyUrl,
    consentText: content.values.consentText,
    smsConsentText: content.sms.enabled ? content.values.smsConsentText : null,
    teaserLabel: content.values.teaserLabel,
    primary: content.values.primary,
    onPrimary: content.values.onPrimary,
    questions: content.questions
  }
}
