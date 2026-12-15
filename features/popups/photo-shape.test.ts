import { deflateSync } from 'node:zlib'
import { describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
import {
  isSvg,
  naturalSize,
  resizedCopy,
  shapeCopy,
  shapeFromPixels,
  shapeSampleSide,
  tooSmall
} from './photo-shape'
import { pngPixels, shapeFromBytes } from './photo-shape-server'

type Rgba = [number, number, number, number]
type Picture = { width: number; height: number; px: Uint8Array }

/** A deterministic noise generator (-1 … 1). */
function noise(seed: number) {
  let x = seed
  return () => {
    x = (x * 1103515245 + 12345) & 0x7fffffff
    return (x % 2001) / 1000 - 1
  }
}

const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)))

function draw(
  width: number,
  height: number,
  paint: (x: number, y: number) => Rgba
): Picture {
  const px = new Uint8Array(width * height * 4)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      px.set(paint(x, y).map(clamp), (y * width + x) * 4)
  return { width, height, px }
}

/** What both sides measure: a nearest-pixel sample, no smoothing. */
function sample(p: Picture) {
  const columns = Math.min(p.width, shapeSampleSide)
  const rows = Math.min(p.height, shapeSampleSide)
  const out = new Uint8Array(columns * rows * 4)
  for (let sy = 0; sy < rows; sy++)
    for (let sx = 0; sx < columns; sx++) {
      const x = Math.floor(((sx + 0.5) * p.width) / columns)
      const y = Math.floor(((sy + 0.5) * p.height) / rows)
      const from = (y * p.width + x) * 4
      out.set(p.px.subarray(from, from + 4), (sy * columns + sx) * 4)
    }
  return shapeFromPixels(out, columns)
}

const white: Rgba = [255, 255, 255, 255]
const clear: Rgba = [0, 0, 0, 0]

/** An amber glass bottle on white: cylinder shading, grain, a soft shadow. */
function amberBottle(bg: Rgba = white, seed = 1) {
  const n = noise(seed)
  return draw(512, 512, (x, y) => {
    const inBody = x > 196 && x < 316 && y > 150 && y < 430
    const inNeck = x > 236 && x < 276 && y > 90 && y <= 150
    if (inBody || inNeck) {
      const half = inBody ? 60 : 20
      const t = (x - 256) / half // -1 … 1 across the bottle
      const light = 0.55 + 0.5 * Math.cos(t * 1.3) + 0.15 * (1 - y / 512)
      const g = n() * 6
      return [200 * light + g, 115 * light + g, 30 * light + g, 255]
    }
    // Its shadow on the floor, fading out.
    const dy = y - 432
    if (dy >= 0 && dy < 24 && Math.abs(x - 256) < 110) {
      const s = 1 - dy / 24
      const v = 255 - 40 * s * (1 - Math.abs(x - 256) / 110)
      return bg[3] ? [v, v, v, 255] : [40, 40, 40, 120 * s]
    }
    return bg
  })
}

/** A white jar on white: soft shading, a grey lid, slight grain. */
function whiteJar(seed = 2) {
  const n = noise(seed)
  return draw(512, 512, (x, y) => {
    const t = (x - 256) / 110
    if (Math.abs(t) <= 1 && y > 200 && y < 420) {
      const v = 246 - 42 * t * t - 10 * ((y - 200) / 220) + n() * 3
      return [v, v, v - 2, 255]
    }
    if (Math.abs(t) <= 1.02 && y > 160 && y <= 200) {
      const v = 214 - 30 * t * t + n() * 3
      return [v, v, v, 255]
    }
    return white
  })
}

/** A minimal pastel box lit from one side: a smooth gradient, no grain. */
function pastelBox() {
  return draw(512, 512, (x, y) => {
    if (x > 140 && x < 372 && y > 120 && y < 400) {
      const light = 0.78 + 0.22 * ((372 - x) / 232) - 0.05 * ((y - 120) / 280)
      return [240 * light, 200 * light, 205 * light, 255]
    }
    return [250, 250, 250, 255]
  })
}

/** A dark matte box: a faint gradient and grain only. */
function darkBox(seed = 9) {
  const n = noise(seed)
  return draw(512, 512, (x, y) => {
    if (x > 150 && x < 360 && y > 140 && y < 400) {
      const v = 18 + 10 * ((x - 150) / 210) + n() * 1.5
      return [v, v, v + 2, 255]
    }
    return white
  })
}

/** A full-bleed lifestyle photo: gradients and grain everywhere. */
function lifestyle(seed = 3) {
  const n = noise(seed)
  return draw(512, 512, (x, y) => [
    120 + 80 * Math.sin(x / 60) + n() * 20,
    100 + 60 * Math.cos(y / 45) + n() * 20,
    90 + 40 * Math.sin((x + y) / 80) + n() * 20,
    255
  ])
}

const segment = (
  px: number,
  py: number,
  [ax, ay, bx, by]: [number, number, number, number]
) => {
  const dx = bx - ax,
    dy = by - ay
  const t = Math.max(
    0,
    Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy))
  )
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy))
}

/** A flat line icon of a shipping box: smoothed strokes of one ink. */
function shippingBoxIcon(
  ink: Rgba = [20, 20, 20, 255],
  bg: Rgba = white,
  stroke = 18
) {
  const lines: [number, number, number, number][] = [
    [110, 180, 402, 180],
    [402, 180, 402, 420],
    [402, 420, 110, 420],
    [110, 420, 110, 180],
    [110, 180, 170, 100],
    [402, 180, 342, 100],
    [170, 100, 342, 100],
    [256, 100, 256, 260]
  ]
  return draw(512, 512, (x, y) => {
    const d = Math.min(...lines.map((l) => segment(x + 0.5, y + 0.5, l)))
    const cover = Math.max(0, Math.min(1, stroke / 2 + 0.5 - d))
    if (cover <= 0) return bg
    if (!bg[3]) return [ink[0], ink[1], ink[2], 255 * cover]
    const mix = (c: number) => bg[c]! * (1 - cover) + ink[c]! * cover
    return [mix(0), mix(1), mix(2), 255]
  })
}

/** A filled two-tone badge: an orange disc with a dark tick. */
function twoToneIcon() {
  return draw(512, 512, (x, y) => {
    const d = Math.hypot(x - 256, y - 256)
    if (segment(x, y, [180, 260, 240, 320]) < 14) return [30, 30, 40, 255]
    if (segment(x, y, [240, 320, 340, 200]) < 14) return [30, 30, 40, 255]
    if (d < 170) return [245, 130, 30, 255]
    return white
  })
}

/** The same picture with ±2 levels of grain (as compression leaves). */
function grainy(p: Picture, seed = 4) {
  const n = noise(seed)
  const px = new Uint8Array(p.px)
  for (let i = 0; i < px.length; i++)
    if (i % 4 !== 3) px[i] = clamp(px[i]! + n() * 2)
  return { ...p, px }
}

/** A real PNG file of these pixels (RGBA, filters 0 and 1). */
function png(p: Picture) {
  const ch = 4
  const raw = Buffer.alloc((p.width * ch + 1) * p.height)
  for (let y = 0; y < p.height; y++) {
    raw[y * (p.width * ch + 1)] = y % 2
    for (let x = 0; x < p.width * ch; x++) {
      const v = p.px[y * p.width * ch + x]!
      const left = x >= ch ? p.px[y * p.width * ch + x - ch]! : 0
      raw[y * (p.width * ch + 1) + 1 + x] = y % 2 ? (v - left + 256) & 0xff : v
    }
  }
  return pngFile(p.width, p.height, 6, deflateSync(raw))
}

function chunk(type: string, body: Buffer) {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(body.length)
  return Buffer.concat([len, Buffer.from(type, 'ascii'), body, Buffer.alloc(4)])
}

function pngFile(
  width: number,
  height: number,
  color: number,
  idat: Buffer,
  extra: Buffer[] = []
) {
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8
  ihdr[9] = color
  return new Uint8Array(
    Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      chunk('IHDR', ihdr),
      ...extra,
      chunk('IDAT', idat),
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

const shop = 'https://cdn.shopify.com/s/files/1/0001/files'

describe('telling a real photo from an icon without AI (POP-IMG-102)', () => {
  it('product photos stay photos: packshots on white or on transparency, a white jar, a smooth minimal box', () => {
    for (const [name, picture] of [
      ['amber bottle on white', amberBottle()],
      ['amber bottle on transparency', amberBottle(clear)],
      ['white jar on white', whiteJar()],
      ['pastel box, smooth light', pastelBox()],
      ['lifestyle photo', lifestyle()],
      ['dark matte box, faint light', darkBox()]
    ] as const) {
      expect(sample(picture).shape, name).not.toBe('icon')
      expect(
        shapeFromBytes(`${shop}/a.png`, png(picture), 512).shape,
        name
      ).not.toBe('icon')
    }
    // The ones with grain or a wide gradient are plainly photos.
    expect(sample(amberBottle()).shape).toBe('photo')
    expect(sample(amberBottle(clear)).shape).toBe('photo')
    expect(sample(lifestyle()).shape).toBe('photo')
  })

  it('flat icons are icons: a line icon of a shipping box, on white or transparency, and a filled two-tone badge', () => {
    for (const [name, picture] of [
      ['line icon on white', shippingBoxIcon()],
      ['thick line icon', shippingBoxIcon(undefined, undefined, 32)],
      ['line icon on transparency', shippingBoxIcon(undefined, clear)],
      ['blue line icon', shippingBoxIcon([20, 60, 200, 255])],
      ['two-tone badge', twoToneIcon()],
      ['line icon with compression grain', grainy(shippingBoxIcon())]
    ] as const) {
      expect(sample(picture), name).toMatchObject({ shape: 'icon' })
      expect(
        shapeFromBytes(`${shop}/a.png`, png(picture), 512),
        name
      ).toMatchObject({ shape: 'icon', reason: 'flat_graphic' })
    }
    // An empty picture is no photo either.
    expect(sample(draw(512, 512, () => white))).toMatchObject({
      shape: 'icon',
      reason: 'blank'
    })
  })

  it('an SVG or a small original is an icon', () => {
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
    // Shopify gave back less than the 512 asked: the original is small.
    expect(
      shapeFromBytes(`${shop}/a.jpg?width=512`, jpeg(300, 300, 20_000), 512)
    ).toMatchObject({ shape: 'icon', reason: 'small' })
  })

  it('never calls a picture small from a copy the store shrank', () => {
    // The store's address asks for a 300-pixel copy: GROS measures the
    // original instead (Shopify), or does not judge the size (elsewhere).
    expect(shapeCopy(`${shop}/bottle_300x.jpg?v=3&width=300`)).toEqual({
      url: `${shop}/bottle.jpg?v=3&width=512`,
      resizedTo: 512
    })
    expect(shapeCopy(`${shop}/bottle_300x300_crop_center.png`)).toEqual({
      url: `${shop}/bottle.png?width=512`,
      resizedTo: 512
    })
    expect(shapeCopy('https://images.example.com/p.jpg?w=300')).toEqual({
      url: 'https://images.example.com/p.jpg?w=300',
      resizedTo: null
    })
    expect(resizedCopy('https://images.example.com/p.jpg?w=300')).toBe(true)
    expect(resizedCopy('https://images.example.com/p_400x.jpg')).toBe(true)
    expect(resizedCopy('https://images.example.com/p.jpg')).toBe(false)
    expect(naturalSize('https://images.example.com/p.jpg?w=300', null)).toBe(
      false
    )
    expect(
      shapeFromBytes(
        'https://images.example.com/p.jpg?w=300',
        jpeg(300, 300, 20_000),
        null
      ).shape
    ).not.toBe('icon')
    // A full-size copy (as wide as asked) says nothing about smallness.
    expect(naturalSize(`${shop}/a.jpg?width=512`, 512, 512)).toBe(false)
    expect(naturalSize('https://images.example.com/p.jpg', null)).toBe(true)
  })

  it('never calls a JPEG an icon from its size alone: a minimal packshot compresses well too', () => {
    // 512 × 512 at about 0.2 and 0.3 bits a pixel: unknown (the browser
    // measures it), never an icon.
    for (const bytes of [6_000, 10_000, 30_000])
      expect(
        shapeFromBytes(`${shop}/a.jpg?width=512`, jpeg(512, 512, bytes), 512)
          .shape
      ).toBeNull()
    // Many bits a pixel: a real photo.
    expect(
      shapeFromBytes(`${shop}/a.jpg?width=512`, jpeg(512, 512, 80_000), 512)
        .shape
    ).toBe('photo')
  })

  it('reads palette PNGs, and stops at the size a PNG promises (a decompression bomb is unknown)', () => {
    // A two-colour palette icon.
    const w = 480,
      h = 480
    const raw = Buffer.alloc((w + 1) * h)
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++)
        raw[y * (w + 1) + 1 + x] =
          x > 140 && x < 340 && y > 140 && y < 340 ? 1 : 0
    const palette = chunk('PLTE', Buffer.from([255, 255, 255, 20, 20, 20]))
    const icon = pngFile(w, h, 3, deflateSync(raw), [palette])
    expect(pngPixels(icon)!.rgba.length).toBe(128 * 128 * 4)
    expect(shapeFromBytes(`${shop}/a.png`, icon, 512)).toMatchObject({
      shape: 'icon'
    })
    // 1,000 × 1,000 promised (3 MB), 20 MB inside.
    const bomb = pngFile(1000, 1000, 2, deflateSync(Buffer.alloc(20_000_000)))
    expect(bomb.length).toBeLessThan(100_000)
    expect(pngPixels(bomb)).toBeNull()
    expect(shapeFromBytes(`${shop}/a.png`, bomb, 512)).toMatchObject({
      shape: null,
      reason: 'png_not_read'
    })
  })
})
