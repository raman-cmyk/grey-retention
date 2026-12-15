import { deflateSync } from 'node:zlib'
import { describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
import { isSvg, shapeFromPixels, tooSmall } from './photo-shape'
import { pngPixels, shapeFromBytes } from './photo-shape-server'

/** A deterministic noise generator for "photo" pixels. */
function noise(seed: number) {
  let x = seed
  return () => {
    x = (x * 1103515245 + 12345) & 0x7fffffff
    return x % 256
  }
}

function rgbaFlat(n = 64 * 64) {
  // A black box on white: two colours.
  const px = new Uint8Array(n * 4)
  for (let i = 0; i < n; i++) {
    const black = i % 64 > 20 && i % 64 < 44 && i > 20 * 64 && i < 44 * 64
    px.set(black ? [10, 10, 10, 255] : [255, 255, 255, 255], i * 4)
  }
  return px
}
function rgbaPhoto(n = 64 * 64) {
  const r = noise(7)
  const px = new Uint8Array(n * 4)
  for (let i = 0; i < n; i++) px.set([r(), r(), r(), 255], i * 4)
  return px
}

/** A real PNG file (8-bit RGB or RGBA) of these pixels. */
function png(
  width: number,
  height: number,
  rgb: (x: number, y: number) => number[],
  alpha = false
) {
  const ch = alpha ? 4 : 3
  const raw = Buffer.alloc((width * ch + 1) * height)
  for (let y = 0; y < height; y++) {
    raw[y * (width * ch + 1)] = y % 2 // filters 0 and 1 (Sub)
    for (let x = 0; x < width; x++) {
      const v = rgb(x, y)
      for (let c = 0; c < ch; c++) {
        const at = y * (width * ch + 1) + 1 + x * ch + c
        const left = x > 0 ? rgb(x - 1, y)[c]! : 0
        raw[at] = y % 2 ? (v[c]! - left + 256) & 0xff : v[c]!
      }
    }
  }
  const chunk = (type: string, body: Buffer) => {
    const len = Buffer.alloc(4)
    len.writeUInt32BE(body.length)
    return Buffer.concat([
      len,
      Buffer.from(type, 'ascii'),
      body,
      Buffer.alloc(4)
    ])
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8
  ihdr[9] = alpha ? 6 : 2
  return new Uint8Array(
    Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      chunk('IHDR', ihdr),
      chunk('IDAT', deflateSync(raw)),
      chunk('IEND', Buffer.alloc(0))
    ])
  )
}

/** A JPEG-shaped file of this size (its frame header, then filler). */
function jpeg(width: number, height: number, bytes: number) {
  const head = [
    0xff,
    0xd8,
    0xff,
    0xc0,
    0x00,
    0x11,
    0x08,
    height >> 8,
    height & 0xff,
    width >> 8,
    width & 0xff,
    0x03,
    0x01,
    0x22,
    0x00,
    0x02,
    0x11,
    0x01,
    0x03,
    0x11,
    0x01
  ]
  const out = new Uint8Array(bytes)
  out.set(head)
  return out
}

describe('telling a real photo from an icon without AI (POP-IMG-102)', () => {
  it('a near-flat picture is an icon; a textured one a photo', () => {
    expect(shapeFromPixels(rgbaFlat()).shape).toBe('icon')
    expect(shapeFromPixels(rgbaPhoto()).shape).toBe('photo')
  })

  it('an SVG or a small picture is an icon', () => {
    expect(isSvg('https://cdn.example.com/files/box.svg?v=2')).toBe(true)
    expect(
      isSvg(
        'https://cdn.example.com/a',
        '<?xml version="1.0"?><svg viewBox="0 0 1 1">'
      )
    ).toBe(true)
    expect(isSvg('https://cdn.example.com/a.jpg')).toBe(false)
    expect(tooSmall(300, 800)).toBe(true)
    expect(tooSmall(400, 800)).toBe(false)
    expect(
      shapeFromBytes(
        'https://cdn.example.com/box.svg',
        new TextEncoder().encode('<svg/>'),
        null
      )
    ).toMatchObject({ shape: 'icon', reason: 'svg' })
  })

  it('decodes a PNG and judges its pixels', () => {
    const flat = png(500, 500, (x, y) =>
      x > 150 && x < 350 && y > 150 && y < 350 ? [0, 0, 0] : [255, 255, 255]
    )
    expect(pngPixels(flat)!.rgba.length).toBeGreaterThan(0)
    expect(shapeFromBytes('https://x.example/a.png', flat, null)).toMatchObject(
      {
        shape: 'icon',
        width: 500,
        height: 500
      }
    )
    const r = noise(3)
    const cache = new Map<string, number[]>()
    const textured = png(500, 500, (x, y) => {
      const k = `${x},${y}`
      if (!cache.has(k)) cache.set(k, [r(), r(), r()])
      return cache.get(k)!
    })
    expect(
      shapeFromBytes('https://x.example/a.png', textured, null).shape
    ).toBe('photo')
    // A small original is an icon at once.
    expect(
      shapeFromBytes(
        'https://x.example/a.png',
        png(120, 120, () => [9, 9, 9]),
        null
      )
    ).toMatchObject({ shape: 'icon', reason: 'small' })
  })

  it('judges a JPEG by how well it compresses; in between it stays unknown', () => {
    // 512 × 512 at 6 KB: about 0.2 bits a pixel, a flat graphic.
    expect(
      shapeFromBytes('https://x.example/a.jpg', jpeg(512, 512, 6_000), 512)
        .shape
    ).toBe('icon')
    // 80 KB: a real photo.
    expect(
      shapeFromBytes('https://x.example/a.jpg', jpeg(512, 512, 80_000), 512)
        .shape
    ).toBe('photo')
    expect(
      shapeFromBytes('https://x.example/a.jpg', jpeg(512, 512, 30_000), 512)
        .shape
    ).toBeNull()
    // The CDN gave back a smaller original: its own size is small.
    expect(
      shapeFromBytes('https://x.example/a.jpg', jpeg(300, 300, 20_000), 512)
    ).toMatchObject({ shape: 'icon', reason: 'small' })
  })
})
