// @vitest-environment node
import { describe, it, expect } from 'vitest'
import sharp from 'sharp'
import {
  pixelComponents,
  contourPath,
  simplifyContour,
  detectCloneSection,
  type CloneOcrLine
} from './clone-detection'
const raster = (svg: string) => sharp(Buffer.from(svg)).png().toBuffer()
describe('code C2/C7 geometry', () => {
  it('traces a faint antialiased curve without turning it into a straight arrow glyph', async () => {
    const png = await raster(
      '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="120"><rect width="200" height="120" fill="white"/><path d="M40 65 C35 95 65 105 83 90 M77 88 L83 90 L80 96" stroke="#8f92d8" fill="none" stroke-width="1"/></svg>'
    )
    const found = await detectCloneSection('s1', png, [])
    expect(
      found.elements.some(
        (e) =>
          e.kind_guess === 'line' &&
          e.bbox.x >= 35 &&
          e.bbox.x <= 42 &&
          e.bbox.height > 20
      )
    ).toBe(true)
    expect(
      found.shapes.some((s) => s.path && s.path.split('L').length > 6)
    ).toBe(true)
  })
  it('preserves every raw measurement through code grouping', async () => {
    const png = await raster(
      '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"><rect width="200" height="100" fill="white"/><rect x="20" y="20" width="20" height="30" fill="#aaaacc"/><rect x="45" y="20" width="20" height="30" fill="#aaaacc"/></svg>'
    )
    const m = await detectCloneSection('s1', png, [])
    const members = m.elements.flatMap((e) => e.member_ids ?? [e.id])
    expect(members.length).toBe(m.raw_elements!.length)
    expect(new Set(members).size).toBe(m.raw_elements!.length)
  })
  it('measures connected boxes directly from pixel positions', () => {
    const mask = new Uint8Array(100)
    mask[23] = 1
    mask[24] = 1
    mask[34] = 1
    expect(pixelComponents(mask, 10, 10, 1)[0].box).toEqual({
      x: 3,
      y: 2,
      width: 2,
      height: 2
    })
  })
  it('bounds component inputs', () =>
    expect(() => pixelComponents(new Uint8Array(1), -1, -1)).toThrow('size'))
  it('retains a hole with opposite winding, rather than filling it', async () => {
    const pixels: number[] = []
    for (let y = 1; y < 9; y++)
      for (let x = 1; x < 9; x++)
        if (x < 3 || x > 6 || y < 3 || y > 6) pixels.push(y * 10 + x)
    const path = contourPath(pixels, 10, 10, 0)
    expect(path.match(/M/g)).toHaveLength(2)
    const { data, info } = await sharp(
      await raster(
        `<svg width="10" height="10" xmlns="http://www.w3.org/2000/svg"><path d="${path}" fill="#000"/></svg>`
      )
    )
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true })
    expect(data[(4 * 10 + 4) * info.channels + 3]).toBe(0)
    expect(data[(1 * 10 + 1) * info.channels + 3]).toBe(255)
  })
  it('keeps a curved contour within its simplification budget', () => {
    const points = Array.from({ length: 101 }, (_, i) => ({
        x: i,
        y: Math.sin((i / 100) * Math.PI) * 30
      })),
      simplified = simplifyContour(points, 1)
    expect(simplified.length).toBeGreaterThan(4)
    expect(simplified.length).toBeLessThan(25)
    expect(simplified[0]).toEqual(points[0])
    expect(simplified.at(-1)).toEqual(points.at(-1))
  })
  it('finds a full-width tilted colour ribbon and measures its angle', async () => {
    const png = await raster(
      '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="120"><rect width="200" height="120" fill="#5555cc"/><path d="M0 60 L200 46 L200 66 L0 80Z" fill="#b3edfb"/></svg>'
    )
    const found = await detectCloneSection('s1', png, [])
    const band = found.shapes.find(
      (s) =>
        s.bbox.width > 190 &&
        s.bbox.height < 50 &&
        Math.abs(s.rotation_deg ?? 0) > 2
    )
    expect(band).toBeDefined()
    expect(band!.rotation_deg).toBeCloseTo(-4, 0)
    expect(band!.path).toContain('L')
    expect(found.coverage_certified).toBe(false)
  })
  it('detects a horizontal gradient with sampled colour stops', async () => {
    const png = await raster(
      '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"><defs><linearGradient id="g"><stop stop-color="#a0e0f0"/><stop offset="1" stop-color="#e0f0ff"/></linearGradient></defs><rect width="200" height="100" fill="url(#g)"/></svg>'
    )
    const m = await detectCloneSection('s1', png, []),
      g = m.shapes.find((s) => s.gradient)?.gradient
    expect(g).toBeDefined()
    expect(g!.angle).toBeCloseTo(0, 0)
    expect(g!.stops).toHaveLength(5)
  })
  it('does not invent a gradient on a flat fill', async () => {
    const png = await raster(
      '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><rect width="100" height="100" fill="#e0f0ff"/></svg>'
    )
    expect(
      (await detectCloneSection('s1', png, [])).shapes.filter((s) => s.gradient)
    ).toEqual([])
  })
  it('measures white ink on a dark background and preserves word evidence', async () => {
    const png = await raster(
      '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="80"><rect width="100" height="80" fill="#333399"/><rect x="20" y="20" width="20" height="20" fill="white"/></svg>'
    )
    const line: CloneOcrLine = {
      id: 't',
      box: { x: 20, y: 20, width: 20, height: 20 },
      text: 'X',
      confidence: 0.8,
      words: [
        {
          id: 'w',
          box: { x: 20, y: 20, width: 20, height: 20 },
          text: 'X',
          confidence: 0.8
        }
      ]
    }
    const text = (await detectCloneSection('s1', png, [line])).elements.find(
      (e) => e.id === 't'
    )!
    expect(text.words[0].ink_colour).toBe('#ffffff')
    expect(text.words[0].ink_density).toBe(1)
    expect(text.words[0].box).toEqual(line.words[0].box)
  })
  it('rejects OCR boxes that claim pixels outside the crop', async () => {
    const png = await sharp({
      create: { width: 100, height: 100, channels: 3, background: 'white' }
    })
      .png()
      .toBuffer()
    await expect(
      detectCloneSection('s1', png, [
        {
          id: 't',
          box: { x: 95, y: 0, width: 20, height: 10 },
          text: 'X',
          confidence: 1,
          words: [
            {
              id: 'w',
              box: { x: 95, y: 0, width: 20, height: 10 },
              text: 'X',
              confidence: 1
            }
          ]
        }
      ])
    ).rejects.toThrow('outside_region')
  })
})
