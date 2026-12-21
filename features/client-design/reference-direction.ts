import { emailFacts } from '@/features/competitors/inbox/facts'
import { sectionEmail } from '@/features/competitors/inbox/sections'
import { offerImageDescriptions } from '@/features/competitors/inspiration/offers'
import { discoverOffers } from '@/features/plan/offers/discovery'

const offerKinds: Record<string, string> = {
  percent_off: 'percent',
  amount_off: 'amount',
  free_shipping: 'shipping',
  gift_with_purchase: 'gift',
  bundle_price: 'bundle',
  bogo: 'bogo',
  tiered: 'tiered',
  early_access: 'early_access',
  loyalty: 'loyalty'
}

/** Reference evidence chooses a mechanic. It never authorizes an offer. */
export function readReferenceDirection(reference: {
  subject: string
  preview: string | null
  angle: string | null
  emailType: string | null
  offerType: string | null
  html: string
}) {
  const { subject, preview, angle, emailType, offerType, html } = reference
  const head = discoverOffers([subject, preview].filter(Boolean).join('\n'))
  const headlineOffer = head.find(({ kind }) => kind !== 'code') ?? head[0]
  if (headlineOffer)
    return {
      subject,
      angle,
      emailType,
      offerKind: headlineOffer.kind,
      offerPercent:
        typeof headlineOffer.value.percent === 'number'
          ? headlineOffer.value.percent
          : null
    }

  const tagged = offerType ? offerKinds[offerType] : undefined
  const { sections } = sectionEmail(html)
  const facts = emailFacts({
    subject,
    preview,
    sections,
    sentAt: '',
    blockSequence: [],
    textRatio: null
  })
  const artwork = discoverOffers(offerImageDescriptions(html).join('\n')).find(
    ({ kind }) => kind !== 'shipping' && kind !== 'code'
  )
  const fromBody =
    facts.offer.kind === 'none'
      ? null
      : facts.offer.kind === 'free_shipping'
        ? 'shipping'
        : facts.offer.kind
  // A standing shipping banner often appears in a story or educational email.
  const bodyOffer = fromBody === 'shipping' && !tagged ? null : fromBody
  return {
    subject,
    angle: angle ?? facts.angle,
    emailType,
    offerKind:
      tagged ??
      artwork?.kind ??
      bodyOffer ??
      (emailType === 'sale' ? 'sale' : null),
    offerPercent:
      typeof artwork?.value.percent === 'number'
        ? artwork.value.percent
        : facts.offer.kind === 'percent'
          ? facts.offer.value
          : null
  }
}
