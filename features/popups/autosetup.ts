import type { Route } from 'next'
import type { CompiledTemplate } from './compile'
import type { PopupList } from './content'

/**
 * POP-AUTO-101 (owner decision, 15 Dec 2026): "the brand owner should only
 * select the desired popup and it should handle the rest". The pure rules
 * GROS uses to set a popup up by itself: which approved code it offers,
 * which Klaviyo list sign-ups join, what the popup is called and how a
 * library style is described. Deterministic and free (no AI, no network);
 * every rule is written so the owner can predict it.
 */

/** Where the owner says what shoppers get (POP-OFFER-202). */
export const offersHref = '/brand/offers' as Route

/** A code the popup may offer: active, unexpired, within the max discount. */
export type OfferCode = {
  id: string
  code: string
  percent: number
  /** When it stops working, ISO; null or missing when it has no end date. */
  expiresAt?: string | null
}

/** A code that ends within this many days is only used when nothing else fits. */
export const codeEndingSoonDays = 14

/**
 * The best approved code: the biggest discount the owner allows (every code
 * here is already within the max discount), preferring codes that do not
 * run out in the next two weeks, then the one that lasts longest, then by
 * name. Null when there is none.
 */
export function bestCode<T extends OfferCode>(
  codes: readonly T[],
  now = new Date()
): T | null {
  const soon = now.getTime() + codeEndingSoonDays * 86_400_000
  const ends = (c: OfferCode) =>
    c.expiresAt ? Date.parse(c.expiresAt) : Number.POSITIVE_INFINITY
  const live = codes.filter((c) => !c.expiresAt || ends(c) > now.getTime())
  return (
    [...live].sort(
      (a, b) =>
        Number(ends(a) <= soon) - Number(ends(b) <= soon) ||
        b.percent - a.percent ||
        ends(b) - ends(a) ||
        a.code.localeCompare(b.code)
    )[0] ?? null
  )
}

/** What GROS names the list it makes when a store has no sign-up list. */
export const popupListName = 'Popup sign-ups'

/** Lists that are never a store's main sign-up list (whole words only). */
const notMain =
  /\b(?:wholesale|vip|tests?|testing|internal|staff|team|seeds?|suppress(?:ed|ion)?|unsub(?:scribed|scribes)?|bounced?|spam|b2b|trade|affiliates?|influencers?|press|retail partners?)\b/i

/**
 * The store's main sign-up list, by one clear rule, in order:
 * 1. a list called "Newsletter" (any case), else one with "newsletter" in
 *    its name;
 * 2. a list for sign-ups or subscribers ("Email list", "Subscribers",
 *    "Sign-ups", "Popup sign-ups", "Master list", "Main list"), the plain
 *    name before one with more words ("Email List (Sunscreen)");
 * never a VIP, wholesale, test, staff or suppression list. The first match
 * in Klaviyo's order wins. Null when nothing matches: GROS then makes a
 * "Popup sign-ups" list when the popup goes live.
 */
export function mainList(lists: readonly PopupList[]): PopupList | null {
  const usable = lists.filter((l) => !notMain.test(l.name))
  const rules = [
    (n: string) => n.trim().toLowerCase() === 'newsletter',
    (n: string) => /newsletter/i.test(n),
    // The plain name wins: "Email List" before "Email List (Sunscreen)".
    (n: string) =>
      /^(?:e-?mail ?list|subscribers|(?:popup )?sign[ -]?ups?|master list|main list)$/i.test(
        n.trim()
      ),
    (n: string) =>
      /\be-?mail ?list\b|\bsubscri(?:bers?|bed)\b|\bsign[ -]?ups?\b|\bopt[ -]?ins?\b|\bmaster\b|\bmain list\b/i.test(
        n
      )
  ]
  for (const rule of rules) {
    const found = usable.find((l) => rule(l.name))
    if (found) return found
  }
  return null
}

/** The kind of popup a style makes, in the owner's words. */
export type PopupKind = 'Card game' | 'Questions' | 'Sign-up'

export function popupKind(
  template: { category: string; tags: string[] },
  compiled?: Pick<CompiledTemplate, 'interaction'> | null
): PopupKind {
  const category = template.category.trim().toLowerCase()
  const tags = template.tags.map((t) => t.toLowerCase())
  if (
    compiled?.interaction?.kind === 'reveal' ||
    category === 'game' ||
    tags.some((t) => t.includes('game') || t.includes('card'))
  )
    return 'Card game'
  if (
    category === 'questions' ||
    tags.some((t) => t.includes('question') || t.includes('quiz'))
  )
    return 'Questions'
  return 'Sign-up'
}

/** "Best for" in one line, from the kind of style. */
export const bestFor: Record<PopupKind, string> = {
  'Card game': 'Card game — most sign-ups for discount offers',
  Questions: 'Ask first — learn what visitors want, then reward them',
  'Sign-up': 'Simple sign-up — one clear offer, quick to fill in'
}

/**
 * The style GROS recommends: with an approved discount code, the first
 * card game; without one, the first questions style (it needs no discount).
 * Falls back to the first style of any kind. Null for an empty library.
 */
export function recommendedStyle(
  styles: readonly { id: string; kind: PopupKind }[],
  hasDiscount: boolean
): string | null {
  const want: PopupKind = hasDiscount ? 'Card game' : 'Questions'
  return styles.find((s) => s.kind === want)?.id ?? styles[0]?.id ?? null
}

const months = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec'
]

/** "Sample Store · Card game · Dec 2026", in the store's time zone. */
export function autoName(
  brandName: string,
  /** The kind of popup, or the style's own title. */
  kind: string,
  now = new Date(),
  timezone = 'UTC'
): string {
  let month = now.getUTCMonth()
  let year = now.getUTCFullYear()
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: timezone,
      year: 'numeric',
      month: 'numeric'
    }).formatToParts(now)
    month =
      Number(parts.find((p) => p.type === 'month')?.value ?? month + 1) - 1
    year = Number(parts.find((p) => p.type === 'year')?.value ?? year)
  } catch {
    // An unknown time zone keeps UTC.
  }
  const brand = brandName.trim().replace(/\s+/g, ' ') || 'My store'
  const tail = ` · ${kind} · ${months[month]} ${year}`
  return `${brand.slice(0, 80 - tail.length).trim()}${tail}`
}
