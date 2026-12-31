import { shopperGroups, type ShopperGroup } from '@/features/offers/plan'
import { groupContent, groupOf } from './groups'
import { openingSlot } from './look'
import { giving, offerInline, offerLabel, type PopupContent } from './content'

/**
 * POP-VISIT-301: the popup the owner chose greets each visitor in its own
 * way. Same popup, same look; only the headline differs. The offer is the
 * new visitor's, unless the owner's plan gives that group another one
 * (`./groups`): coming back or leaving never earns a better offer by itself.
 */

/** Everyone but a new visitor, in the order the editor shows them. */
export const visitors = [
  {
    key: 'returning',
    name: 'Came back',
    who: 'Visited before, not signed in to your store'
  },
  ...shopperGroups
] as const satisfies readonly { key: string; name: string; who: string }[]
export type Visitor = 'returning' | ShopperGroup

export const visitorName = (key: Visitor) =>
  visitors.find((v) => v.key === key)!.name

/** Whose popup differs in its words alone; a big cart needs its own offer. */
export const greeted = ['returning', 'bought', 'leaving'] as const
export type Greeted = (typeof greeted)[number]

/** The headline GROS writes: only the greeting and the popup's own offer. */
export function greeting(visitor: Greeted, content: PopupContent): string {
  // A new visitor's offer may be for a first order: not said to a customer.
  if (visitor === 'bought') return 'Welcome back'
  const label = offerLabel(content.offer)
  if (visitor === 'returning')
    return label
      ? `Still thinking? ${label} is waiting`
      : 'Good to see you again'
  return label ? `Before you go: ${offerInline(label)}` : 'Before you go'
}

/** The popup as this visitor sees it; null is a new visitor. */
export function visitorContent(
  content: PopupContent,
  visitor: Visitor | null
): PopupContent {
  if (!visitor) return content
  const group = visitor === 'returning' ? undefined : groupOf(content, visitor)
  // Emptied: GROS's own words again.
  const own = content.visitors?.headings?.[visitor] || null
  const shown = group ? groupContent(content, group) : content
  const heading =
    own ?? (group || visitor === 'big_cart' ? null : greeting(visitor, content))
  return heading === null
    ? shown
    : {
        ...shown,
        values: {
          ...shown.values,
          // POP-FROM-001: the page they meet first greets them.
          [openingSlot(shown)]: heading
        }
      }
}

/** Who gets a popup that differs from a new visitor's, as it is saved. */
export function visitorsOf(content: PopupContent): Visitor[] {
  return visitors
    .map((v) => v.key)
    .filter((key) => {
      if (key !== 'returning' && groupOf(content, key)) return true
      if (content.visitors?.same || key === 'big_cart') return false
      // The moment of leaving is only known with a mouse.
      return key !== 'leaving' || content.display.devices !== 'mobile'
    })
}

/** Those whose popup differs in its words alone. */
export const greetedOf = (content: PopupContent) =>
  visitorsOf(content).filter(
    (v): v is Greeted =>
      v !== 'big_cart' && (v === 'returning' || !groupOf(content, v))
  )

/**
 * The editor's words and chat work on the version in view: its headline
 * stands in for the popup's, everything else is shared.
 */
export function inView(
  content: PopupContent,
  visitor: Visitor | null
): PopupContent {
  if (!visitor) return content
  const { visitors: settings, ...rest } = content
  const slot = openingSlot(content)
  return {
    ...rest,
    values: {
      ...content.values,
      // The field stays empty while he types; the preview never is.
      [slot]:
        settings?.headings?.[visitor] ??
        visitorContent(content, visitor).values[slot]
    },
    sources: {
      ...content.sources,
      [slot]: settings?.headings?.[visitor] ? 'owner' : 'brand_voice'
    }
  }
}

/** Puts an edit made on that version back: a new headline is its own only. */
export function fromView(
  content: PopupContent,
  visitor: Visitor | null,
  next: PopupContent
): PopupContent {
  if (!visitor) return next
  const slot = openingSlot(content)
  const heading = next.values[slot]
  const sources = { ...next.sources }
  if (content.sources[slot]) sources[slot] = content.sources[slot]
  else delete sources[slot]
  let settings = content.visitors
  if (heading !== inView(content, visitor).values[slot]) {
    const headings = { ...settings?.headings, [visitor]: heading }
    // Back to GROS's words (Undo): they follow the offer again.
    const written = visitorContent({ ...content, visitors: undefined }, visitor)
      .values[slot]
    if (heading === written) delete headings[visitor]
    settings = { ...settings, headings }
  }
  return {
    ...next,
    values: { ...next.values, [slot]: content.values[slot] },
    sources,
    ...(settings ? { visitors: settings } : {})
  }
}

/**
 * The chat checks every headline against the popup's offer, so on a visitor
 * with an offer of their own it works with that one.
 */
export function chatView(
  content: PopupContent,
  visitor: Visitor | null
): PopupContent {
  const seen = inView(content, visitor)
  const group =
    visitor && visitor !== 'returning' ? groupOf(content, visitor) : undefined
  if (!group) return seen
  return giving(seen, group.offer)
}

/** Puts a chat edit back: what each shopper is given never changes here. */
export function fromChat(
  content: PopupContent,
  visitor: Visitor | null,
  next: PopupContent
): PopupContent {
  if (!visitor) return next
  return fromView(content, visitor, giving(next, content.offer, content.groups))
}

/**
 * What GROS publishes by itself (another photo, a won test) never starts
 * greeting visitors: only the owner's own Go live does.
 */
export function greetedAsLive<T extends { versions?: unknown }>(
  payload: T,
  published: unknown
): T {
  if ((published as { versions?: unknown } | null)?.versions) return payload
  const same = { ...payload }
  delete same.versions
  return same
}
