import type { ShopperGroup } from '@/features/offers/plan'
import {
  giving,
  offerInline,
  offerLabel,
  sendsCodeByEmail,
  type PopupContent,
  type PopupGroup
} from './content'
import { slotDefaults, textSlots, type TextSlot } from './slots'

/**
 * POP-OFFER-202: one popup, the right offer for each shopper. A group sees
 * the same popup with its own offer in it; nothing else differs.
 */

/** Words that never carry an offer: consent and labels stay as they are. */
const keep = new Set<TextSlot>([
  'consentText',
  'smsConsentText',
  'privacyLabel',
  'emailLabel',
  'askBackLabel',
  'dismissLabel'
])

const escaped = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** The popup as this group sees it. */
export function groupContent(
  content: PopupContent,
  group: PopupGroup
): PopupContent {
  const from = offerLabel(content.offer)
  const to = offerLabel(group.offer)!
  if (!from) return giving(content, group.offer)
  // "Get 15% off today" names the other offer: it becomes this one. Words
  // that still speak of it after that go back to the plain ones.
  const values = { ...content.values }
  const named = new RegExp(escaped(from), 'gi')
  const left =
    content.offer.mode === 'code'
      ? new RegExp(
          `\\b${content.offer.percent}\\s?%|\\b${escaped(content.offer.code)}\\b`,
          'i'
        )
      : content.offer.mode === 'offer' && content.offer.code
        ? new RegExp(`\\b${escaped(content.offer.code)}\\b`, 'i')
        : null
  for (const slot of textSlots) {
    if (keep.has(slot)) continue
    const text = values[slot].replace(named, (_match, at: number) =>
      at === 0 ? to : offerInline(to)
    )
    // Its own percent may be the same number: only the other's words go.
    const own = text.replace(new RegExp(escaped(to), 'gi'), '')
    values[slot] = left?.test(own) ? slotDefaults[slot] : text
  }
  return giving({ ...content, values }, group.offer)
}

/** Every version of the popup a shopper can see, the new visitor's first. */
export const everyVersion = (content: PopupContent): PopupContent[] => [
  content,
  ...(content.groups ?? []).map((g) => groupContent(content, g))
]

/** Does any shopper get a code this popup sends by email? */
export const anyCodeByEmail = (content: PopupContent) =>
  everyVersion(content).some(sendsCodeByEmail)

export const groupOf = (content: PopupContent, group: ShopperGroup) =>
  content.groups?.find((g) => g.group === group)
