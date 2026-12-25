/**
 * POP-IMG-102: telling a real photo from an icon or illustration without
 * AI. Pure (no Node or browser APIs), so the server and the Ready screen
 * use the same rules.
 *
 * Only strong signs make an icon, because a wrong "icon" hides a good photo:
 * - an SVG;
 * - an original under 400 pixels on its shortest side (never judged from a
 *   copy the store or GROS asked a CDN to shrink);
 * - a near-flat graphic: once its plain background (or transparency) is set
 *   aside, the subject is almost all one to three exact colours (a flat ink
 *   with only thin smoothed edges), AND the picture has a large plain
 *   background or a tiny palette. A product photo, even a minimal packshot
 *   on white, has shading, gradients and grain in its subject, so its
 *   colours spread.
 * Anything else is a photo when its subject's colours clearly spread, and
 * unknown in between (unknown never stops a picture from being used).
 * Only for pictures the vision check has not passed: a checked clean photo
 * is never second-guessed.
 */

export type PhotoShape = 'photo' | 'icon'

/** A natural size under this (shortest side) is an icon, not a photo. */
export const minPhotoSide = 400

/** The sample both sides measure: at most this many pixels a side. */
export const shapeSampleSide = 128

export type ShapeAnswer = {
  shape: PhotoShape | null
  /** Why, in a few words (stored with the answer). */
  reason: string
  width?: number
  height?: number
}

/** The subject's share in its three main exact colours for an icon … */
export const iconInkShare = 0.85
/** … and below this share its colours clearly spread: a photo. */
export const photoInkShare = 0.6

const transparent = 4096

/**
 * The flatness rule over an RGBA sample of `width` columns, taken WITHOUT
 * smoothing (nearest pixel: the browser's canvas with image smoothing off,
 * the server's grid), so a flat ink keeps its exact colour.
 */
export function shapeFromPixels(
  rgba: ArrayLike<number>,
  width?: number
): ShapeAnswer {
  const n = Math.floor(rgba.length / 4)
  const w = Math.max(1, Math.min(n, width ?? Math.round(Math.sqrt(n))))
  const h = Math.floor(n / w)
  if (n < 64 || h < 4 || w < 4) return { shape: null, reason: 'too_few_pixels' }
  const at = (i: number) => ({
    r: rgba[i * 4]!,
    g: rgba[i * 4 + 1]!,
    b: rgba[i * 4 + 2]!,
    a: rgba[i * 4 + 3]!
  })
  const coarse = (i: number) => {
    const p = at(i)
    return p.a < 32
      ? transparent
      : ((p.r >> 4) << 8) | ((p.g >> 4) << 4) | (p.b >> 4)
  }
  // The background: the colour (or transparency) of most of the border.
  const border: number[] = []
  for (let x = 0; x < w; x++) border.push(x, (h - 1) * w + x)
  for (let y = 1; y < h - 1; y++) border.push(y * w, y * w + w - 1)
  const edge = new Map<number, number[]>()
  for (const i of border) {
    const k = coarse(i)
    const list = edge.get(k) ?? []
    list.push(i)
    edge.set(k, list)
  }
  const [bgKey, bgList] = [...edge.entries()].sort(
    (a, b) => b[1].length - a[1].length
  )[0]!
  const plain = bgList.length / border.length >= 0.6
  let bg: { r: number; g: number; b: number } | null = null
  if (plain && bgKey !== transparent) {
    const sum = { r: 0, g: 0, b: 0 }
    for (const i of bgList) {
      const p = at(i)
      sum.r += p.r
      sum.g += p.g
      sum.b += p.b
    }
    bg = {
      r: sum.r / bgList.length,
      g: sum.g / bgList.length,
      b: sum.b / bgList.length
    }
  }
  const isBackground = (i: number) => {
    const p = at(i)
    if (p.a < 32) return true
    return (
      !!bg &&
      Math.max(
        Math.abs(p.r - bg.r),
        Math.abs(p.g - bg.g),
        Math.abs(p.b - bg.b)
      ) <= 10
    )
  }
  // The subject's brightness levels, and the whole picture's palette.
  const levels = new Array<number>(256).fill(0)
  const palette = new Map<number, number>()
  let subject = 0
  let background = 0
  for (let i = 0; i < w * h; i++) {
    const k = coarse(i)
    palette.set(k, (palette.get(k) ?? 0) + 1)
    if (isBackground(i)) {
      background++
      continue
    }
    const p = at(i)
    levels[Math.round(0.299 * p.r + 0.587 * p.g + 0.114 * p.b)]!++
    subject++
  }
  const total = w * h
  if (subject < total * 0.01) return { shape: 'icon', reason: 'blank' }
  // The three richest five-level windows of brightness, at least 12
  // levels apart (three distinct inks): a flat ink sits in one (exact
  // colour, give or take compression); shading or a gradient spreads
  // across its neighbours, which never count.
  const left = [...levels]
  let ink = 0
  for (let pick = 0; pick < 3; pick++) {
    let best = -1,
      mass = 0
    for (let v = 0; v < 256; v++) {
      let m = 0
      for (let d = -2; d <= 2; d++) m += left[v + d] ?? 0
      if (m > mass) {
        mass = m
        best = v
      }
    }
    if (best < 0) break
    ink += mass
    for (let d = -12; d <= 12; d++)
      if (left[best + d] != null) left[best + d] = 0
  }
  const inkShare = ink / subject
  const tinyPalette =
    [...palette.values()].filter((c) => c / total >= 0.005).length <= 6
  const plainBackground =
    plain && (bgKey === transparent || background / total >= 0.3)
  if (inkShare >= iconInkShare && (plainBackground || tinyPalette))
    return { shape: 'icon', reason: 'flat_graphic' }
  if (inkShare < photoInkShare) return { shape: 'photo', reason: 'photo' }
  return { shape: null, reason: 'unsure' }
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

/** The natural size rule (false when the size is unknown). */
export function tooSmall(width?: number | null, height?: number | null) {
  return !!width && !!height && Math.min(width, height) < minPhotoSide
}

const sizeParams = ['width', 'height', 'w', 'h', 'crop', 'size', 'resize']
const sizeSuffix =
  /_(?:\d+x\d*|\d*x\d+|pico|icon|thumb|small|compact|medium|large|grande)(?:_crop_[a-z]+)?(?:@\dx)?(?:\.progressive)?(?=\.(?:jpe?g|png|webp|gif)$)/i

const shopifyHost = (u: URL) =>
  u.hostname === 'cdn.shopify.com' || u.pathname.startsWith('/cdn/shop/')

/**
 * An address that asks a CDN for a smaller copy (`_300x.jpg`, `?width=`,
 * `?w=` …): its own size says nothing about the original's.
 */
export function resizedCopy(url: string): boolean {
  try {
    const u = new URL(url)
    return (
      sizeParams.some((p) => u.searchParams.has(p)) ||
      sizeSuffix.test(u.pathname)
    )
  } catch {
    return false
  }
}

/**
 * The address to measure a picture's shape from, and the width it asks
 * for: on Shopify's CDN the original's address (size suffixes and size
 * parameters removed) at `width` (the CDN never enlarges, so a copy
 * narrower than asked is the original's own size); elsewhere the address
 * as it is (`resizedTo` null).
 */
export function shapeCopy(
  url: string,
  width = 512
): { url: string; resizedTo: number | null } {
  let u: URL
  try {
    u = new URL(url)
  } catch {
    return { url, resizedTo: null }
  }
  if (u.protocol !== 'https:' || !shopifyHost(u))
    return { url, resizedTo: null }
  for (const p of sizeParams) u.searchParams.delete(p)
  u.pathname = u.pathname.replace(sizeSuffix, '')
  u.searchParams.set('width', String(width))
  return { url: u.toString(), resizedTo: width }
}

/**
 * Whether a measured size is the original's: the copy came back narrower
 * than asked (the CDN never enlarges), or nothing was asked and the
 * address itself is not a resized copy.
 */
export function naturalSize(
  url: string,
  resizedTo: number | null,
  width?: number | null
): boolean {
  if (resizedTo != null) return width != null && width < resizedTo
  return !resizedCopy(url)
}
