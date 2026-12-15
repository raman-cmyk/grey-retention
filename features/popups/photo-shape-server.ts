import 'server-only'
import { inflateSync } from 'node:zlib'
import { imageSize } from '@/features/photo-tags/dimensions'
import { sniffImage } from '@/features/inbox/images'
import {
  isSvg,
  shapeFromPixels,
  tooSmall,
  type ShapeAnswer
} from './photo-shape'

/**
 * POP-IMG-102: the server's no-AI look at a picture's bytes (the 512-pixel
 * copy GROS already fetches, or the original when its host cannot resize).
 * - SVG: an icon.
 * - Its own size under 400 pixels (shortest side): an icon.
 * - PNG: decoded here (8-bit, not interlaced; a palette PNG with few
 *   colours is an icon at once) and judged by `shapeFromPixels`.
 * - JPEG and WebP cannot be decoded here (no image library): judged by how
 *   well they compress. A near-flat graphic takes very few bits per pixel;
 *   a real photo many. In between it stays unknown and the Ready screen's
 *   browser measures it.
 */

/** Below this many bits per pixel a JPEG or WebP is a flat graphic. */
export const flatBitsPerPixel = 0.3
/** At or above this many, a real photo. */
export const photoBitsPerPixel = 1.0

type Png = {
  width: number
  height: number
  depth: number
  color: number
  interlace: number
  palette: number
  data: Buffer[]
}

function readPng(b: Buffer): Png | null {
  if (b.length < 33 || b.readUInt32BE(0) !== 0x89504e47) return null
  const png: Png = {
    width: 0,
    height: 0,
    depth: 0,
    color: 0,
    interlace: 0,
    palette: 0,
    data: []
  }
  let at = 8
  while (at + 12 <= b.length) {
    const size = b.readUInt32BE(at)
    const type = b.toString('ascii', at + 4, at + 8)
    const body = b.subarray(at + 8, at + 8 + size)
    if (at + 12 + size > b.length) return null
    if (type === 'IHDR' && size === 13) {
      png.width = body.readUInt32BE(0)
      png.height = body.readUInt32BE(4)
      png.depth = body[8]!
      png.color = body[9]!
      png.interlace = body[12]!
    } else if (type === 'PLTE') png.palette = Math.floor(size / 3)
    else if (type === 'IDAT') png.data.push(body)
    else if (type === 'IEND') break
    at += 12 + size
  }
  return png.width && png.height ? png : null
}

/** A sample of a PNG's pixels as RGBA (at most about 4,096), or null. */
export function pngPixels(bytes: Uint8Array): {
  rgba: Uint8Array
  width: number
  height: number
  palette: number
  color: number
} | null {
  const png = readPng(Buffer.from(bytes))
  if (!png) return null
  const channels = { 0: 1, 2: 3, 4: 2, 6: 4 }[png.color as 0 | 2 | 4 | 6]
  if (
    png.color === 3 ||
    !channels ||
    png.depth !== 8 ||
    png.interlace !== 0 ||
    png.width * png.height > 2_500_000
  )
    return {
      rgba: new Uint8Array(0),
      width: png.width,
      height: png.height,
      palette: png.palette,
      color: png.color
    }
  let raw: Buffer
  try {
    raw = inflateSync(Buffer.concat(png.data))
  } catch {
    return null
  }
  const stride = png.width * channels
  if (raw.length < (stride + 1) * png.height) return null
  const out = Buffer.alloc(stride * png.height)
  for (let y = 0; y < png.height; y++) {
    const filter = raw[y * (stride + 1)]!
    const src = y * (stride + 1) + 1
    const row = y * stride
    for (let x = 0; x < stride; x++) {
      const v = raw[src + x]!
      const a = x >= channels ? out[row + x - channels]! : 0
      const up = y > 0 ? out[row - stride + x]! : 0
      const c = y > 0 && x >= channels ? out[row - stride + x - channels]! : 0
      let p: number
      if (filter === 0) p = v
      else if (filter === 1) p = v + a
      else if (filter === 2) p = v + up
      else if (filter === 3) p = v + ((a + up) >> 1)
      else if (filter === 4) {
        const e = a + up - c
        const pa = Math.abs(e - a),
          pb = Math.abs(e - up),
          pc = Math.abs(e - c)
        p = v + (pa <= pb && pa <= pc ? a : pb <= pc ? up : c)
      } else return null
      out[row + x] = p & 0xff
    }
  }
  const total = png.width * png.height
  const step = Math.max(1, Math.floor(total / 4096))
  const count = Math.floor(total / step)
  const rgba = new Uint8Array(count * 4)
  for (let i = 0; i < count; i++) {
    const at = i * step * channels
    const k = i * 4
    if (channels === 1 || channels === 2) {
      rgba[k] = rgba[k + 1] = rgba[k + 2] = out[at]!
      rgba[k + 3] = channels === 2 ? out[at + 1]! : 255
    } else {
      rgba[k] = out[at]!
      rgba[k + 1] = out[at + 1]!
      rgba[k + 2] = out[at + 2]!
      rgba[k + 3] = channels === 4 ? out[at + 3]! : 255
    }
  }
  return {
    rgba,
    width: png.width,
    height: png.height,
    palette: png.palette,
    color: png.color
  }
}

/**
 * The look at one picture's bytes. `resizedTo` is the width the CDN was
 * asked for (a smaller original comes back at its own size), or null when
 * the bytes are the original.
 */
export function shapeFromBytes(
  url: string,
  bytes: Uint8Array,
  resizedTo: number | null
): ShapeAnswer {
  const head = Buffer.from(bytes.subarray(0, 512)).toString('utf8')
  if (isSvg(url, head)) return { shape: 'icon', reason: 'svg' }
  const type = sniffImage(bytes)?.contentType
  if (!type) return { shape: null, reason: 'unknown_type' }
  const size = imageSize(bytes)
  const width = size?.width,
    height = size?.height
  // The CDN never enlarges: smaller than asked means the original is small.
  const natural = resizedTo == null || (width != null && width < resizedTo)
  if (natural && tooSmall(width, height))
    return { shape: 'icon', reason: 'small', width, height }
  if (type === 'image/png') {
    const px = pngPixels(bytes)
    if (px && px.color === 3 && px.palette > 0 && px.palette <= 64)
      return { shape: 'icon', reason: 'few_colours', width, height }
    if (px && px.rgba.length)
      return { ...shapeFromPixels(px.rgba), width, height }
    return { shape: null, reason: 'png_not_read', width, height }
  }
  if ((type === 'image/jpeg' || type === 'image/webp') && width && height) {
    const bits = (bytes.length * 8) / (width * height)
    if (bits < flatBitsPerPixel)
      return { shape: 'icon', reason: 'flat_compression', width, height }
    if (bits >= photoBitsPerPixel)
      return { shape: 'photo', reason: 'photo_compression', width, height }
    return { shape: null, reason: 'unsure', width, height }
  }
  return { shape: null, reason: 'unknown_type', width, height }
}
