/**
 * POP-IMG-102: telling a real photo from an icon or illustration without
 * AI. Pure (no Node or browser APIs), so the server and the Ready screen
 * use the same rules.
 *
 * An image is an icon when it is an SVG, when its own size is small (its
 * shortest side under 400 pixels), or when it is near-flat: a few colours
 * covering almost everything (a large plain background with a simple
 * shape), or almost no variation in brightness. A real photo has hundreds
 * of colours and texture everywhere.
 */

export type PhotoShape = 'photo' | 'icon'

/** A natural size under this (shortest side) is an icon, not a photo. */
export const minPhotoSide = 400

export type ShapeAnswer = {
  shape: PhotoShape | null
  /** Why, in a few words (stored with the answer). */
  reason: string
  width?: number
  height?: number
}

/**
 * The flatness rule over RGBA pixels (any small sample, e.g. 64 × 64).
 * Transparent pixels count as one colour (the background).
 */
export function shapeFromPixels(rgba: ArrayLike<number>): ShapeAnswer {
  const n = Math.floor(rgba.length / 4)
  if (n < 16) return { shape: null, reason: 'too_few_pixels' }
  const bins = new Map<number, number>()
  let sum = 0,
    sumSq = 0,
    opaque = 0
  for (let i = 0; i < n; i++) {
    const r = rgba[i * 4]!,
      g = rgba[i * 4 + 1]!,
      b = rgba[i * 4 + 2]!,
      a = rgba[i * 4 + 3]!
    const key = a < 32 ? 4096 : ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4)
    bins.set(key, (bins.get(key) ?? 0) + 1)
    if (a >= 32) {
      const y = 0.299 * r + 0.587 * g + 0.114 * b
      sum += y
      sumSq += y * y
      opaque++
    }
  }
  const counts = [...bins.values()].sort((x, y) => y - x)
  const top = counts[0]! / n
  // Colours that cover a visible part of the image (at least 0.5%).
  const significant = counts.filter((c) => c / n >= 0.005).length
  const mean = opaque ? sum / opaque : 0
  const spread = opaque
    ? Math.sqrt(Math.max(0, sumSq / opaque - mean * mean))
    : 0
  if (significant <= 6) return { shape: 'icon', reason: 'few_colours' }
  if (significant <= 14 && top >= 0.45)
    return { shape: 'icon', reason: 'flat_background' }
  if (spread < 10) return { shape: 'icon', reason: 'no_variation' }
  return { shape: 'photo', reason: 'photo' }
}

/** An SVG by its address or its first bytes. */
export function isSvg(url: string, head?: string): boolean {
  let path = url
  try {
    path = new URL(url).pathname
  } catch {
    // Keep the raw address.
  }
  if (/\.svgz?$/i.test(path)) return true
  return (
    !!head && /^\s*(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*<svg\b/i.test(head)
  )
}

/** The natural size rule (null when the size is unknown). */
export function tooSmall(width?: number | null, height?: number | null) {
  return !!width && !!height && Math.min(width, height) < minPhotoSide
}
