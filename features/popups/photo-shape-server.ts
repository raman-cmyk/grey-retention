import 'server-only'
import { inflateSync } from 'node:zlib'
import { imageSize } from '@/features/photo-tags/dimensions'
import { sniffImage } from '@/features/inbox/images'
import {
  isSvg,
  naturalSize,
  shapeFromPixels,
  shapeSampleSide,
  tooSmall,
  type ShapeAnswer
} from './photo-shape'

/**
 * POP-IMG-102: the server's no-AI look at a picture's bytes (the 512-pixel
 * copy of the original, see `shapeCopy`).
 * - SVG: an icon.
 * - The original under 400 pixels (shortest side): an icon. A size read
 *   from a copy the CDN shrank says nothing and is never used.
 * - PNG (8-bit, any colour type, not interlaced): decoded here, sampled
 *   without smoothing and judged by `shapeFromPixels`. Inflating stops at
 *   the size the header promises (a "decompression bomb" is unknown).
 * - JPEG and WebP cannot be decoded here (no image library). Many bits per
 *   pixel is a photo; anything else stays unknown and the Ready screen's
 *   browser measures it. Few bits per pixel is never an icon on its own: a
 *   minimal packshot on white compresses as well as an icon.
 */

/** At or above this many bits per pixel, a JPEG or WebP is a real photo. */
export const photoBitsPerPixel = 1.0

type Png = {
  width: number
  height: number
  depth: number
  color: number
  interlace: number
  palette: Buffer | null
  alpha: Buffer | null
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
    palette: null,
    alpha: null,
    data: []
  }
  let at = 8
  while (at + 12 <= b.length) {
    const size = b.readUInt32BE(at)
    const type = b.toString('ascii', at + 4, at + 8)
    if (at + 12 + size > b.length) return null
    const body = b.subarray(at + 8, at + 8 + size)
    if (type === 'IHDR' && size === 13) {
      png.width = body.readUInt32BE(0)
      png.height = body.readUInt32BE(4)
      png.depth = body[8]!
      png.color = body[9]!
      png.interlace = body[12]!
    } else if (type === 'PLTE') png.palette = body
    else if (type === 'tRNS') png.alpha = body
    else if (type === 'IDAT') png.data.push(body)
    else if (type === 'IEND') break
    at += 12 + size
  }
  return png.width && png.height ? png : null
}

/**
 * A PNG's pixels as an RGBA sample of at most `shapeSampleSide` a side,
 * nearest pixel (no smoothing), or null when it cannot be read here.
 */
export function pngPixels(bytes: Uint8Array): {
  rgba: Uint8Array
  /** The sample's columns. */
  columns: number
  width: number
  height: number
} | null {
  const png = readPng(Buffer.from(bytes))
  if (!png) return null
  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[
    png.color as 0 | 2 | 3 | 4 | 6
  ]
  if (
    !channels ||
    png.depth !== 8 ||
    png.interlace !== 0 ||
    (png.color === 3 && !png.palette) ||
    png.width * png.height > 2_500_000
  )
    return null
  const stride = png.width * channels
  const expected = (stride + 1) * png.height
  let raw: Buffer
  try {
    // Never more than the header promises.
    raw = inflateSync(Buffer.concat(png.data), { maxOutputLength: expected })
  } catch {
    return null
  }
  if (raw.length < expected) return null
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
  const columns = Math.min(png.width, shapeSampleSide)
  const rows = Math.min(png.height, shapeSampleSide)
  const rgba = new Uint8Array(columns * rows * 4)
  for (let sy = 0; sy < rows; sy++) {
    const y = Math.min(
      png.height - 1,
      Math.floor(((sy + 0.5) * png.height) / rows)
    )
    for (let sx = 0; sx < columns; sx++) {
      const x = Math.min(
        png.width - 1,
        Math.floor(((sx + 0.5) * png.width) / columns)
      )
      const from = y * stride + x * channels
      const k = (sy * columns + sx) * 4
      if (png.color === 3) {
        const i = out[from]!
        const pal = png.palette!
        rgba[k] = pal[i * 3] ?? 0
        rgba[k + 1] = pal[i * 3 + 1] ?? 0
        rgba[k + 2] = pal[i * 3 + 2] ?? 0
        rgba[k + 3] = png.alpha?.[i] ?? 255
      } else if (channels <= 2) {
        rgba[k] = rgba[k + 1] = rgba[k + 2] = out[from]!
        rgba[k + 3] = channels === 2 ? out[from + 1]! : 255
      } else {
        rgba[k] = out[from]!
        rgba[k + 1] = out[from + 1]!
        rgba[k + 2] = out[from + 2]!
        rgba[k + 3] = channels === 4 ? out[from + 3]! : 255
      }
    }
  }
  return { rgba, columns, width: png.width, height: png.height }
}

/**
 * The look at one picture's bytes. `url` is the address measured (see
 * `shapeCopy`); `resizedTo` the width the CDN was asked for, or null when
 * nothing was asked.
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
  if (naturalSize(url, resizedTo, width) && tooSmall(width, height))
    return { shape: 'icon', reason: 'small', width, height }
  if (type === 'image/png') {
    const px = pngPixels(bytes)
    if (px) return { ...shapeFromPixels(px.rgba, px.columns), width, height }
    return { shape: null, reason: 'png_not_read', width, height }
  }
  if ((type === 'image/jpeg' || type === 'image/webp') && width && height) {
    const bits = (bytes.length * 8) / (width * height)
    if (bits >= photoBitsPerPixel)
      return { shape: 'photo', reason: 'photo_compression', width, height }
    return { shape: null, reason: 'unsure', width, height }
  }
  return { shape: null, reason: 'unknown_type', width, height }
}
