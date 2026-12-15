import type { CompiledTemplate } from './compile'
import type { PopupContent } from './content'
import {
  cleanPhoto,
  photoFocus,
  samplePhotoCheck,
  type PhotoCheck
} from './photo-check'
import { safeImageUrl } from './slots'
import type { PhotoShape } from './photo-shape'

/**
 * POP-IMG-101: every popup gets a picture, and the right one. Pure, for
 * tests.
 *
 * - Never a photo GROS KNOWS has words, badges, arrows or a watermark (its
 *   check said so, or its file name or description names a banner, badge,
 *   infographic, logo …).
 * - Checked clean photos come first. When none is checked yet (no vision
 *   model, or the checks have not run), a safe fallback is used: a
 *   product's MAIN catalog image (the first, featured one: usually a clean
 *   packshot; gallery images are the usual infographics and are never in
 *   the library), or a website photo the site reader kept as a lifestyle
 *   photo. A fallback is marked unchecked (`imageUnchecked`) and is shown
 *   whole on a soft brand-colour panel, never cropped; when its check finds
 *   words, GROS swaps it for the next one (only a photo GROS chose, never
 *   the owner's own).
 * - Among the usable ones, the best for this template's picture: the
 *   slot's shape, a clear subject, a crop that keeps it, a best seller,
 *   and one no other popup of the store already shows ("image can be
 *   different").
 */

/** A library photo with what GROS knows about it. */
export type PhotoCandidate = {
  url: string
  kind?: 'product' | 'lifestyle'
  /** The catalog's main product image, or a photo from the store's pages. */
  source?: 'catalog' | 'site'
  alt?: string | null
  check?: PhotoCheck | null
  /** The check's design details (PHOTO-TAG-002), when it has them. */
  look?: PhotoLookDetails | null
  /** The product's best-seller place (1 = best), for catalog photos. */
  bestseller?: number | null
  /**
   * POP-IMG-102: not a physical product (shipping protection, a gift card,
   * a tip …): never a popup's picture.
   */
  addOn?: boolean
  /**
   * POP-IMG-102: measured without AI: a real photo, or an icon (an SVG, a
   * small original or a near-flat graphic); null or absent while unknown.
   * Only for pictures the vision check has not passed: an unchecked icon is
   * never a fallback, a measured photo is preferred, unknown is allowed. A
   * checked clean photo is never second-guessed by it.
   */
  shape?: PhotoShape | null
}

export type PhotoLookDetails = {
  kind?: string | null
  people?: boolean | null
  plainBackground?: boolean | null
  cropSafe?: boolean | null
  width?: number | null
  height?: number | null
}

/** The shape of the template's picture: the popup's side column, or its own slot. */
export type ImageSlot = {
  /** Width ÷ height the picture is shown at on a desktop. */
  ratio: number
  /** Phones show it as a short strip above the words (cropped). */
  phoneStrip: boolean
}

/** GROS's side column is tall (about 320 × 460); a template's own slot is square. */
export function imageSlotOf(template: CompiledTemplate): ImageSlot {
  return template.boundImages?.includes('image')
    ? { ratio: 1, phoneStrip: false }
    : { ratio: 0.7, phoneStrip: true }
}

/** A photo GROS knows a popup must not show. */
export function knownBadPhoto(p: PhotoCandidate): boolean {
  if (p.check) return !cleanPhoto(p.check)
  return samplePhotoCheck({
    url: p.url,
    alt: p.alt,
    kind: p.kind ?? 'product'
  }).hasText
}

/**
 * POP-IMG-102: measured as an icon and not passed by the vision check (a
 * check's answer always wins over the no-AI guess).
 */
export const iconGuess = (p: PhotoCandidate) =>
  p.shape === 'icon' && !(p.check && cleanPhoto(p.check))

/**
 * POP-IMG-102: never a popup's picture: words GROS knows of, an add-on
 * (shipping protection, a gift card …), or an unchecked icon.
 */
export function unusablePhoto(p: PhotoCandidate): boolean {
  return !!p.addOn || iconGuess(p) || knownBadPhoto(p)
}

/** A catalog main image or a website lifestyle photo (the safe kinds). */
const safeKind = (p: PhotoCandidate) =>
  p.source === 'catalog' || (p.source === 'site' && p.kind === 'lifestyle')

/**
 * An unchecked photo that is safe to show meanwhile: a product's main
 * image or a website lifestyle photo, never an add-on and never measured
 * as an icon (a measured photo ranks first; unknown is allowed).
 */
export function fallbackPhoto(p: PhotoCandidate): boolean {
  if (p.check || unusablePhoto(p)) return false
  return safeKind(p)
}

export type RankContext = {
  /** Pictures other popups of the store already show. */
  used?: ReadonlySet<string>
  /** Words of the offer or best seller to match (the product's title). */
  product?: string | null
  /** The vision ranking's order of clean photos (best first), when it ran. */
  preferred?: readonly string[]
}

const lookScore: Record<string, number> = {
  lifestyle: 10,
  model: 10,
  packshot: 6,
  group: 3,
  ugc: -2,
  detail: -2,
  texture: -6,
  other: -4
}

/** How well a usable photo fits this popup (higher is better). */
export function photoScore(
  p: PhotoCandidate,
  slot: ImageSlot,
  ctx: RankContext = {}
): number {
  const checked = !!p.check && cleanPhoto(p.check)
  // Unchecked: a website lifestyle photo before a product's main image,
  // and one measured as a real photo before one not measured yet.
  let score = checked ? 100 : p.source === 'catalog' ? 40 : 45
  if (!checked && p.shape === 'photo') score += 6
  if (p.kind === 'lifestyle' || p.check?.type === 'lifestyle') score += 12
  const look = p.look ?? {}
  if (look.kind) score += lookScore[look.kind] ?? 0
  if (look.people) score += 3
  // The slot's shape: a picture far from it loses part of itself.
  if (look.width && look.height) {
    const off = Math.abs(Math.log(look.width / look.height / slot.ratio))
    score -= Math.min(12, off * 8)
  }
  if (look.cropSafe) score += 4
  else if (p.check) {
    // A subject far from the middle is harder to keep in a crop.
    const dx = p.check.focalX - 0.5
    const dy = p.check.focalY - 0.5
    score -= Math.min(6, Math.sqrt(dx * dx + dy * dy) * 12)
  }
  if (look.plainBackground && look.kind === 'packshot') score += 2
  if (p.bestseller && p.bestseller > 0) score += Math.max(0, 8 - p.bestseller)
  if (ctx.product && p.alt) {
    const a = p.alt.toLowerCase()
    const words = ctx.product
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length > 3)
    if (words.length && words.some((w) => a.includes(w))) score += 6
  }
  if (checked && ctx.preferred) {
    const at = ctx.preferred.indexOf(p.url)
    if (at >= 0) score += Math.max(0, 20 - at * 5)
  }
  if (ctx.used?.has(p.url)) score -= 30
  return score
}

/**
 * The usable photos, best first: checked clean ones, then safe fallbacks.
 * Known bad photos and unchecked gallery or website product photos never
 * appear. Ties keep the library's order (best sellers first).
 */
export function rankPopupPhotos<P extends PhotoCandidate>(
  photos: readonly P[],
  slot: ImageSlot,
  ctx: RankContext = {}
): P[] {
  return photos
    .map((p, i) => ({ p, i }))
    .filter(
      ({ p }) =>
        !!safeImageUrl(p.url) &&
        !p.addOn &&
        ((!!p.check && cleanPhoto(p.check)) || fallbackPhoto(p))
    )
    .map((x) => ({ ...x, s: photoScore(x.p, slot, ctx) }))
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .map((x) => x.p)
}

export type PopupPhoto = {
  url: string
  /** Checked clean; false for a fallback shown whole until it is checked. */
  checked: boolean
  focus: { x: number; y: number } | null
}

/** The best usable photo, or null when the store has none at all. */
export function bestPopupPhoto(
  photos: readonly PhotoCandidate[],
  slot: ImageSlot,
  ctx: RankContext = {}
): PopupPhoto | null {
  const top = rankPopupPhotos(photos, slot, ctx)[0]
  const url = top ? safeImageUrl(top.url) : null
  if (!top || !url) return null
  const checked = !!top.check && cleanPhoto(top.check)
  return { url, checked, focus: checked ? photoFocus(top.check) : null }
}

/** Puts a chosen library photo into the content (GROS's choice or the owner's). */
export function withPhoto(
  content: PopupContent,
  photo: PopupPhoto,
  source: 'photo_library' | 'owner' = 'photo_library'
): PopupContent {
  const next: PopupContent = {
    ...content,
    values: { ...content.values, image: photo.url },
    sources: { ...content.sources, image: source }
  }
  delete next.imageFocus
  delete next.imageUnchecked
  if (photo.focus) next.imageFocus = { url: photo.url, ...photo.focus }
  if (!photo.checked) next.imageUnchecked = { url: photo.url }
  return next
}

/** The picture is a fallback still waiting for its check. */
export const uncheckedImage = (content: PopupContent) =>
  !!content.values.image && content.imageUnchecked?.url === content.values.image

/**
 * Keeps GROS's picture right as checks finish (drafts when opened, the
 * Ready screen, and the monitor for live popups):
 * - no picture yet (and the owner did not remove it): the best usable one;
 * - GROS's unchecked fallback that a check found words on: the next one;
 * - GROS's unchecked fallback now checked clean: kept, now cropped around
 *   its subject like any checked photo.
 * The owner's own picture is never replaced. Returns the same object when
 * nothing changes.
 */
export function refreshPhoto(
  content: PopupContent,
  photos: readonly PhotoCandidate[],
  slot: ImageSlot,
  ctx: RankContext = {}
): PopupContent {
  const image = content.values.image
  if (!image) {
    if (content.sources.image === 'owner') return content
    const best = bestPopupPhoto(photos, slot, ctx)
    return best ? withPhoto(content, best) : content
  }
  if (!uncheckedImage(content) || content.sources.image === 'owner')
    return content
  const own = photos.find((p) => p.url === image)
  const unusable = !own || unusablePhoto(own)
  if (!unusable && own?.check && cleanPhoto(own.check))
    return withPhoto(content, {
      url: image,
      checked: true,
      focus: photoFocus(own.check)
    })
  if (!unusable) return content
  // Words found (or no longer in the library): the next usable photo.
  const next = bestPopupPhoto(
    photos.filter((p) => p.url !== image),
    slot,
    ctx
  )
  if (next) return withPhoto(content, next)
  const bare: PopupContent = {
    ...content,
    values: { ...content.values, image: '' }
  }
  delete bare.imageFocus
  delete bare.imageUnchecked
  return bare
}

/** Candidates in score order, whatever is known of them yet. */
function byScore<P extends PhotoCandidate>(
  photos: readonly P[],
  slot: ImageSlot
): P[] {
  return photos
    .map((p, i) => ({ p, i, s: photoScore(p, slot) }))
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .map((x) => x.p)
}

/**
 * The photos worth checking right now: the top unchecked candidates. The
 * no-AI shape never keeps a photo from its vision check (only add-ons and
 * photos GROS knows have words are skipped).
 */
export function photosToCheckNow(
  photos: readonly PhotoCandidate[],
  slot: ImageSlot,
  max = 8
): string[] {
  return byScore(
    photos.filter(
      (p) =>
        !p.check &&
        !p.addOn &&
        !knownBadPhoto(p) &&
        safeKind(p) &&
        !!safeImageUrl(p.url)
    ),
    slot
  )
    .slice(0, max)
    .map((p) => p.url)
}

/**
 * POP-IMG-102: the top unchecked candidates whose shape is not known yet:
 * `server` for those never measured, `browser` for those the server could
 * not tell (or never measured). A checked photo needs no shape.
 */
export function photosToMeasure(
  photos: readonly PhotoCandidate[],
  slot: ImageSlot,
  by: 'server' | 'browser',
  max = 8
): string[] {
  return byScore(
    photos.filter(
      (p) =>
        !p.check &&
        !p.addOn &&
        !knownBadPhoto(p) &&
        safeKind(p) &&
        !!safeImageUrl(p.url) &&
        (by === 'server' ? p.shape === undefined : !p.shape)
    ),
    slot
  )
    .slice(0, max)
    .map((p) => p.url)
}

/** The Ready screen's choices: the chosen picture's alternatives, best first. */
export function photoAlternatives(
  photos: readonly PhotoCandidate[],
  slot: ImageSlot,
  current: string,
  ctx: RankContext = {},
  max = 4
): { url: string; checked: boolean }[] {
  const ranked = rankPopupPhotos(photos, slot, ctx).filter(
    (p) => p.url !== current
  )
  const clean = ranked.filter((p) => !!p.check && cleanPhoto(p.check))
  // Clean ones; unchecked ones only when nothing is checked yet.
  return (clean.length ? clean : ranked).slice(0, max).map((p) => ({
    url: p.url,
    checked: !!p.check && cleanPhoto(p.check)
  }))
}
