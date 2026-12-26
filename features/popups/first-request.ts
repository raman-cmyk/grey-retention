import type { GalleryItem } from './gallery'

/**
 * POP-UX-201: "What popup are we building today?". GROS picks the closest
 * design from the owner's words by simple rules (no AI spend), makes the
 * popup, and hands the words to the popup's own chat, which applies them.
 * The words wait in this tab only, never in the address.
 */
const key = 'gros-popup-first-request'

export function keepFirstRequest(words: string) {
  try {
    if (words) sessionStorage.setItem(key, words.slice(0, 2000))
    else sessionStorage.removeItem(key)
  } catch {
    // Without tab storage the popup is still made; the owner asks in chat.
  }
}

/** The waiting words, once: reading them clears them. */
export function takeFirstRequest(): string {
  try {
    const words = sessionStorage.getItem(key) ?? ''
    sessionStorage.removeItem(key)
    return words
  } catch {
    return ''
  }
}

type Kind = 'questions' | 'game' | 'simple'

export function kindOf(
  item: Pick<GalleryItem, 'bestFor' | 'category' | 'tags'>
): Kind {
  const words = [item.bestFor ?? '', item.category, ...item.tags]
    .join(' ')
    .toLowerCase()
  if (/\b(card game|games?|spin|wheel|slot)\b/.test(words)) return 'game'
  if (/\b(ask first|questions?|quiz)\b/.test(words)) return 'questions'
  return 'simple'
}

/** The design closest to the owner's words; GROS's pick when none is named. */
export function styleForWords(
  words: string,
  gallery: readonly GalleryItem[]
): GalleryItem | null {
  const text = words.toLowerCase()
  const named = gallery.find((g) => text.includes(g.title.toLowerCase()))
  if (named) return named
  const want: Kind | null =
    /\b(ask|asks|question|questions|quiz|learn|find out|what they)\b/.test(text)
      ? 'questions'
      : /\b(game|spin|wheel|cards?|slot|scratch|play)\b/.test(text)
        ? 'game'
        : /\b(simple|no discount|without a discount|newsletter)\b/.test(text)
          ? 'simple'
          : null
  return (
    (want ? gallery.find((g) => kindOf(g) === want) : undefined) ??
    gallery.find((g) => g.recommended) ??
    gallery[0] ??
    null
  )
}

/** "Most sign-ups for discount offers": what a design is good for. */
export function forWords(item: Pick<GalleryItem, 'bestFor' | 'description'>) {
  const words = (item.bestFor ?? '').split(' — ').pop() || item.description
  return words.charAt(0).toUpperCase() + words.slice(1)
}
