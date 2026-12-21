import sharp from 'sharp'
import { groupMeasuredComponents } from './clone-detection-groups'
import { z } from 'zod'
import { cloneBoxSchema, imageDigest, type CloneBox } from './clone-quality'

export const cloneMeasurementVersion = '2026-12-17.1'
const hex = z.string().regex(/^#[a-f0-9]{6}$/)
export const ocrWordSchema = z.strictObject({
  id: z.string(),
  box: cloneBoxSchema,
  text: z.string().max(5000),
  confidence: z.number().min(0).max(1)
})
export const ocrLineSchema = z.strictObject({
  id: z.string(),
  box: cloneBoxSchema,
  text: z.string().max(5000),
  confidence: z.number().min(0).max(1),
  words: z.array(ocrWordSchema).min(1).max(200)
})
export type CloneOcrLine = z.infer<typeof ocrLineSchema>
export const detectedElementSchema = z.strictObject({
  id: z.string().min(1).max(120),
  bbox: cloneBoxSchema,
  kind_guess: z.enum(['text', 'image', 'shape', 'line']),
  ocr_text: z.string().max(5000),
  confidence: z.number().min(0).max(1),
  est_font_px: z.number().positive().nullable(),
  colours: z.array(hex).max(12),
  rotation_deg: z.number().min(-180).max(180).nullable(),
  corner_radius: z.number().nonnegative().nullable(),
  border: z
    .strictObject({ width: z.number().nonnegative(), colour: hex })
    .nullable(),
  subject_coverage: z.number().min(0).max(1).nullable(),
  subject_centre: z.strictObject({ x: z.number(), y: z.number() }).nullable(),
  words: z
    .array(
      ocrWordSchema.extend({
        ink_colour: hex,
        ink_density: z.number().min(0).max(1),
        cap_height_px: z.number().nonnegative()
      })
    )
    .max(200),
  measured: z.literal(true),
  provenance: z.enum(['ocr', 'colour-region', 'foreground-component']),
  shape_id: z.string().nullable(),
  member_ids: z.array(z.string()).optional(),
  price_parts: z
    .strictObject({ main: cloneBoxSchema, cents: cloneBoxSchema })
    .optional(),
  text_geometry_verified: z.literal(true).optional(),
  physical_owners: z.array(z.string()).max(30).optional(),
  split_from: z.string().max(120).optional(),
  recovery_of: z.string().max(120).optional()
})
export type DetectedCloneElement = z.infer<typeof detectedElementSchema>
export const tracedShapeSchema = z.strictObject({
  id: z.string(),
  element_id: z.string(),
  bbox: cloneBoxSchema,
  type: z.enum(['contour', 'gradient']),
  path: z.string().max(32000).nullable(),
  fill_rule: z.literal('nonzero'),
  colour: hex,
  rotation_deg: z.number().min(-180).max(180).nullable(),
  gradient: z
    .strictObject({
      type: z.literal('linear'),
      angle: z.number(),
      stops: z
        .array(
          z.strictObject({ position: z.number().min(0).max(1), colour: hex })
        )
        .min(2)
        .max(8)
    })
    .nullable(),
  max_simplification_error_px: z.number().nonnegative(),
  pixel_area: z.int().nonnegative(),
  confidence: z.number().min(0).max(1),
  path_space: z.literal('section').optional(),
  path_transform_rotation_deg: z.literal(0).optional()
})
export type TracedCloneShape = z.infer<typeof tracedShapeSchema>
export const detectedSectionSchema = z.strictObject({
  version: z.enum(['2026-12-16.2', '2026-12-16.3', cloneMeasurementVersion]),
  section_id: z.string(),
  source_digest: z.string().regex(/^[a-f0-9]{64}$/),
  width: z.int().positive(),
  height: z.int().positive(),
  elements: z.array(detectedElementSchema).max(1500),
  shapes: z.array(tracedShapeSchema).max(800),
  warnings: z.array(z.string()).max(1000),
  coverage_certified: z.literal(false),
  raw_elements: z.array(detectedElementSchema).max(1500).optional()
})
export type DetectedCloneSection = z.infer<typeof detectedSectionSchema>
type RGB = [number, number, number]
type Component = { pixels: number[]; box: CloneBox; colour: RGB; area: number }
const distance = (a: RGB, b: RGB) =>
  Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
const colour = (rgb: RGB) =>
  '#' + rgb.map((n) => Math.round(n).toString(16).padStart(2, '0')).join('')
const hue = (rgb: RGB) => {
  const max = Math.max(...rgb),
    min = Math.min(...rgb),
    d = max - min
  if (!d) return 0
  return (
    ((((max === rgb[0]
      ? (rgb[1] - rgb[2]) / d
      : max === rgb[1]
        ? (rgb[2] - rgb[0]) / d + 2
        : (rgb[0] - rgb[1]) / d + 4) *
      60) %
      360) +
      360) %
    360
  )
}
const rgbAt = (data: Buffer, p: number): RGB => [
  data[p * 3],
  data[p * 3 + 1],
  data[p * 3 + 2]
]
const inside = (b: CloneBox, w: number, h: number) =>
  b.x >= 0 && b.y >= 0 && b.x + b.width <= w + 1 && b.y + b.height <= h + 1

/** Eight-connected components. Pixel indexes, not model coordinates, define every box. */
export function pixelComponents(
  mask: Uint8Array,
  width: number,
  height: number,
  minArea = 8
): { pixels: number[]; box: CloneBox }[] {
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 1 ||
    height < 1 ||
    width * height > 8000000 ||
    mask.length !== width * height
  )
    throw Error('clone_component_size')
  const seen = new Uint8Array(mask.length),
    queue = new Int32Array(mask.length),
    out: { pixels: number[]; box: CloneBox }[] = []
  for (let p = 0; p < mask.length; p++)
    if (mask[p] && !seen[p]) {
      let front = 0,
        end = 1,
        left = p % width,
        right = left,
        top = Math.floor(p / width),
        bottom = top
      queue[0] = p
      seen[p] = 1
      const pixels: number[] = []
      while (front < end) {
        const at = queue[front++],
          x = at % width,
          y = Math.floor(at / width)
        pixels.push(at)
        left = Math.min(left, x)
        right = Math.max(right, x)
        top = Math.min(top, y)
        bottom = Math.max(bottom, y)
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++) {
            const nx = x + dx,
              ny = y + dy,
              next = ny * width + nx
            if (
              nx >= 0 &&
              nx < width &&
              ny >= 0 &&
              ny < height &&
              mask[next] &&
              !seen[next]
            ) {
              seen[next] = 1
              queue[end++] = next
            }
          }
      }
      if (pixels.length >= minArea)
        out.push({
          pixels,
          box: {
            x: left,
            y: top,
            width: right - left + 1,
            height: bottom - top + 1
          }
        })
    }
  return out
}
type Point = { x: number; y: number }
const segmentDistance = (p: Point, a: Point, b: Point) => {
  const dx = b.x - a.x,
    dy = b.y - a.y,
    t = Math.max(
      0,
      Math.min(
        1,
        ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)
      )
    )
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy)
}
/** Iterative RDP: bounded stack even for a long hand-drawn contour. */
export function simplifyContour(points: Point[], epsilon = 1): Point[] {
  if (points.length < 3) return points
  const keep = new Uint8Array(points.length),
    stack: [[number, number]] | [number, number][] = [[0, points.length - 1]]
  keep[0] = 1
  keep[points.length - 1] = 1
  while (stack.length) {
    const [from, to] = stack.pop()!
    let max = epsilon,
      index = -1
    for (let i = from + 1; i < to; i++) {
      const d = segmentDistance(points[i], points[from], points[to])
      if (d > max) {
        max = d
        index = i
      }
    }
    if (index >= 0) {
      keep[index] = 1
      stack.push([from, index], [index, to])
    }
  }
  return points.filter((_, i) => keep[i])
}
/** Directed pixel-cell edges preserve exterior and hole winding; no rectangle replaces a curve. */
export function contourPath(
  pixels: number[],
  width: number,
  height: number,
  epsilon = 1,
  outerOnly = false
) {
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 1 ||
    height < 1 ||
    width * height > 8000000 ||
    pixels.some((p) => !Number.isInteger(p) || p < 0 || p >= width * height) ||
    !Number.isFinite(epsilon) ||
    epsilon < 0 ||
    epsilon > 4
  )
    throw Error('clone_contour_input')
  const mask = new Uint8Array(width * height)
  for (const p of pixels) mask[p] = 1
  const stride = width + 1,
    edges = new Map<number, number[]>()
  const edge = (x: number, y: number, nx: number, ny: number) => {
    const from = y * stride + x,
      to = ny * stride + nx
    const list = edges.get(from) ?? []
    list.push(to)
    edges.set(from, list)
  }
  for (const p of pixels) {
    const x = p % width,
      y = Math.floor(p / width)
    if (!y || !mask[p - width]) edge(x, y, x + 1, y)
    if (x === width - 1 || !mask[p + 1]) edge(x + 1, y, x + 1, y + 1)
    if (y === height - 1 || !mask[p + width]) edge(x + 1, y + 1, x, y + 1)
    if (!x || !mask[p - 1]) edge(x, y + 1, x, y)
  }
  const paths: string[] = []
  let count = 0
  while (edges.size) {
    const first = edges.keys().next().value as number,
      points: Point[] = []
    let at = first,
      closed = false
    for (let step = 0; step <= width * height * 4; step++) {
      points.push({ x: at % stride, y: Math.floor(at / stride) })
      if (points.length > 100000)
        throw Error('clone_contour_requires_subdivision')
      const nexts = edges.get(at),
        next = nexts?.pop()
      if (!nexts?.length) edges.delete(at)
      if (next === undefined) break
      at = next
      if (at === first) {
        closed = true
        points.push(points[0])
        break
      }
    }
    if (!closed) throw Error('clone_contour_open_boundary')
    if (points.length < 5) continue
    const signedArea =
      points
        .slice(1)
        .reduce((sum, p, i) => sum + points[i].x * p.y - p.x * points[i].y, 0) /
      2
    if (outerOnly && signedArea < 0) continue
    const simplified = simplifyContour(points, epsilon)
    paths.push(
      simplified.map((p, i) => (i ? 'L' : 'M') + p.x + ' ' + p.y).join(' ') +
        ' Z'
    )
    count += simplified.length
    if (count > 6000) throw Error('clone_contour_requires_subdivision')
  }
  return paths.join(' ')
}
/** Slope of the column centres is robust to a diagonal ribbon clipped by the section edge. */
export function componentRotation(pixels: number[], width: number) {
  const columns = new Map<number, { sum: number; count: number }>()
  for (const p of pixels) {
    const x = p % width,
      v = columns.get(x) ?? { sum: 0, count: 0 }
    v.sum += Math.floor(p / width)
    v.count++
    columns.set(x, v)
  }
  if (columns.size < 8) return null
  const points = [...columns].map(([x, v]) => ({ x, y: v.sum / v.count })),
    mx = points.reduce((s, p) => s + p.x, 0) / points.length,
    my = points.reduce((s, p) => s + p.y, 0) / points.length
  const variance = points.reduce((s, p) => s + (p.x - mx) ** 2, 0)
  return variance
    ? (Math.atan(
        points.reduce((s, p) => s + (p.x - mx) * (p.y - my), 0) / variance
      ) *
        180) /
        Math.PI
    : null
}
function palette(data: Buffer) {
  const bins = new Map<number, { sum: RGB; count: number }>()
  for (let p = 0; p < data.length / 3; p += 2) {
    const c = rgbAt(data, p),
      key = (c[0] >> 5) * 64 + (c[1] >> 5) * 8 + (c[2] >> 5),
      v = bins.get(key) ?? { sum: [0, 0, 0], count: 0 }
    v.count++
    c.forEach((n, i) => (v.sum[i] += n))
    bins.set(key, v)
  }
  const out: RGB[] = []
  for (const v of [...bins.values()].sort((a, b) => b.count - a.count)) {
    const c = v.sum.map((n) => n / v.count) as RGB
    if (v.count < 12) break
    if (out.every((p) => distance(p, c) > 30)) out.push(c)
    if (out.length === 10) break
  }
  return out
}
function estimateCornerRadius(c: Component, width: number) {
  const b = c.box,
    mask = new Set(c.pixels)
  if (c.area / (b.width * b.height) < 0.65) return null
  const corners = [
    { x: b.x, y: b.y, dx: 1, dy: 1 },
    { x: b.x + b.width - 1, y: b.y, dx: -1, dy: 1 },
    { x: b.x, y: b.y + b.height - 1, dx: 1, dy: -1 },
    { x: b.x + b.width - 1, y: b.y + b.height - 1, dx: -1, dy: -1 }
  ]
  const gaps = corners.map((p) => {
    let gap = 0
    while (
      gap < Math.min(b.width, b.height) / 2 &&
      !mask.has((p.y + p.dy * gap) * width + p.x + p.dx * gap)
    )
      gap++
    return gap / (1 - Math.SQRT1_2)
  })
  const radius = gaps.reduce((n, r) => n + r, 0) / 4
  return Math.max(...gaps) - Math.min(...gaps) <= 4
    ? Math.min(Math.min(b.width, b.height) / 2, Math.round(radius))
    : null
}
function textInk(data: Buffer, width: number, height: number, box: CloneBox) {
  const left = Math.max(0, Math.floor(box.x)),
    top = Math.max(0, Math.floor(box.y)),
    right = Math.min(width, Math.ceil(box.x + box.width)),
    bottom = Math.min(height, Math.ceil(box.y + box.height))
  const samples: RGB[] = []
  for (let y = top; y < bottom; y++)
    for (let x = left; x < right; x++) samples.push(rgbAt(data, y * width + x))
  const border: RGB[] = []
  for (let x = left; x < right; x++) {
    border.push(rgbAt(data, Math.max(0, top - 2) * width + x))
    border.push(rgbAt(data, Math.min(height - 1, bottom + 1) * width + x))
  }
  const background = [0, 1, 2].map(
    (c) =>
      border.map((p) => p[c]).sort((a, b) => a - b)[
        Math.floor(border.length / 2)
      ] ?? 255
  ) as RGB
  const sorted = [...samples].sort(
    (a, b) => distance(b, background) - distance(a, background)
  )
  const ink = sorted.slice(0, Math.max(1, Math.round(sorted.length * 0.18)))
  const rgb = ink
    .reduce((a, b) => a.map((n, i) => n + b[i]) as RGB, [0, 0, 0] as RGB)
    .map((n) => n / ink.length) as RGB
  const threshold = Math.max(20, distance(rgb, background) * 0.4)
  return {
    ink_colour: colour(rgb),
    ink_density:
      samples.filter((c) => distance(c, background) > threshold).length /
      Math.max(1, samples.length),
    cap_height_px: box.height
  }
}
function gradientBands(
  data: Buffer,
  width: number,
  height: number,
  sectionId: string,
  offset: number,
  warnings: string[]
) {
  const rows: { left: RGB; right: RGB }[] = []
  const median = (samples: RGB[]) =>
    [0, 1, 2].map(
      (c) =>
        samples.map((p) => p[c]).sort((a, b) => a - b)[
          Math.floor(samples.length / 2)
        ]
    ) as RGB
  for (let y = 0; y < height; y++) {
    const left: RGB[] = [],
      right: RGB[] = []
    for (let x = 0; x < Math.min(16, width); x += 2) {
      left.push(rgbAt(data, y * width + x))
      right.push(rgbAt(data, y * width + width - 1 - x))
    }
    rows.push({ left: median(left), right: median(right) })
  }
  const bands: { start: number; end: number }[] = []
  let start = 0
  for (let y = 1; y <= height; y++)
    if (
      y === height ||
      distance(rows[y].left, rows[y - 1].left) +
        distance(rows[y].right, rows[y - 1].right) >
        24
    ) {
      if (y - start >= 30) bands.push({ start, end: y })
      start = y
    }
  const shapes: TracedCloneShape[] = []
  for (const band of bands) {
    const n = band.end - band.start,
      mx = (width - 1) / 2,
      my = (band.start + band.end - 1) / 2
    const samples: { x: number; y: number; rgb: RGB }[] = []
    for (
      let y = band.start + 1;
      y < band.end - 1;
      y += Math.max(1, Math.floor(n / 80))
    )
      samples.push(
        { x: 0, y, rgb: rows[y].left },
        { x: width - 1, y, rgb: rows[y].right }
      )
    const mean = median(samples.map((s) => s.rgb)),
      varX = samples.reduce((v, s) => v + (s.x - mx) ** 2, 0),
      varY = samples.reduce((v, s) => v + (s.y - my) ** 2, 0)
    const average = [0, 1, 2].map(
      (c) => samples.reduce((v, s) => v + s.rgb[c], 0) / samples.length
    ) as RGB
    const dx = [0, 1, 2].map(
      (c) =>
        samples.reduce((v, s) => v + (s.x - mx) * (s.rgb[c] - average[c]), 0) /
        (varX || 1)
    ) as RGB
    const dy = [0, 1, 2].map(
      (c) =>
        samples.reduce((v, s) => v + (s.y - my) * (s.rgb[c] - average[c]), 0) /
        (varY || 1)
    ) as RGB
    const variation = Math.hypot(
      ...dx.map((v, c) => Math.abs(v) * (width - 1) + Math.abs(dy[c]) * (n - 1))
    )
    if (variation < 12) continue
    const value = (x: number, y: number) =>
      average.map((v, c) =>
        Math.max(0, Math.min(255, v + dx[c] * (x - mx) + dy[c] * (y - my)))
      ) as RGB
    const error =
      samples.reduce((v, s) => v + distance(s.rgb, value(s.x, s.y)), 0) /
      samples.length
    if (error > 10) {
      warnings.push(
        'Nonlinear/background texture requires further measurement at y=' +
          band.start
      )
      continue
    }
    const channel = dx
      .map((v, c) => Math.abs(v) * width + Math.abs(dy[c]) * n)
      .reduce((best, v, c, array) => (v > array[best] ? c : best), 0)
    const norm = Math.hypot(dx[channel], dy[channel]),
      ux = dx[channel] / norm,
      uy = dy[channel] / norm,
      span = Math.abs(ux) * (width - 1) + Math.abs(uy) * (n - 1)
    const id = sectionId + ':gradient:' + (offset + shapes.length)
    shapes.push({
      id,
      element_id: id,
      bbox: { x: 0, y: band.start, width, height: n },
      type: 'gradient',
      path: null,
      fill_rule: 'nonzero',
      colour: colour(mean),
      rotation_deg: 0,
      gradient: {
        type: 'linear',
        angle: (Math.atan2(uy, ux) * 180) / Math.PI,
        stops: [0, 0.25, 0.5, 0.75, 1].map((position) => ({
          position,
          colour: colour(
            value(
              mx + ux * span * (position - 0.5),
              my + uy * span * (position - 0.5)
            )
          )
        }))
      },
      max_simplification_error_px: 0,
      pixel_area: width * n,
      confidence: Math.max(0.7, 1 - error / 50)
    })
  }
  return shapes
}
/** C2/C7 raster measurements. OCR is a worker port, and no AI chooses a coordinate. */
export async function detectCloneSection(
  sectionId: string,
  bytes: Buffer,
  rawOcr: CloneOcrLine[]
): Promise<DetectedCloneSection> {
  if (!/^[a-zA-Z0-9:_-]{1,80}$/.test(sectionId) || bytes.length > 16000000)
    throw Error('clone_detection_input')
  const image = sharp(bytes, { limitInputPixels: 8000000 })
    .flatten({ background: '#ffffff' })
    .removeAlpha()
  const { data, info } = await image
      .raw()
      .toBuffer({ resolveWithObject: true }),
    { width, height } = info
  if (width > 2000 || height > 4096) throw Error('clone_detection_region_limit')
  const ocr = z.array(ocrLineSchema).max(1000).parse(rawOcr),
    warnings: string[] = [],
    elements: DetectedCloneElement[] = [],
    shapes: TracedCloneShape[] = []
  if (
    ocr.some(
      (l) =>
        !inside(l.box, width, height) ||
        l.words.some((w) => !inside(w.box, width, height))
    )
  )
    throw Error('clone_ocr_outside_region')
  const textMask = new Uint8Array(width * height)
  for (const line of ocr) {
    const words = line.words.map((w) => ({
      ...w,
      ...textInk(data, width, height, w.box)
    }))
    for (const word of line.words)
      if (/[\p{L}\p{N}]/u.test(word.text))
        for (
          let y = Math.max(0, Math.floor(word.box.y) - 1);
          y < Math.min(height, Math.ceil(word.box.y + word.box.height) + 1);
          y++
        )
          for (
            let x = Math.max(0, Math.floor(word.box.x) - 1);
            x < Math.min(width, Math.ceil(word.box.x + word.box.width) + 1);
            x++
          )
            textMask[y * width + x] = 1
    elements.push({
      id: line.id,
      bbox: line.box,
      kind_guess: /[\p{L}\p{N}]/u.test(line.text) ? 'text' : 'line',
      ocr_text: line.text,
      confidence: line.confidence,
      est_font_px: Math.round(line.box.height / 0.72),
      colours: [...new Set(words.map((w) => w.ink_colour))].slice(0, 12),
      rotation_deg: null,
      corner_radius: null,
      border: null,
      subject_coverage: null,
      subject_centre: null,
      words,
      measured: true,
      provenance: 'ocr',
      shape_id: null
    })
    if (line.confidence < 0.7) warnings.push('Low OCR confidence: ' + line.id)
  }
  const colours = palette(data),
    flatMask = new Uint8Array(width * height)
  let serial = 0
  for (const c of colours) {
    const mask = new Uint8Array(width * height),
      glyphMask = new Uint8Array(width * height),
      base = colours[0] ?? [255, 255, 255]
    for (const element of elements.filter((e) => e.kind_guess === 'text'))
      for (const w of element.words) {
        const ink = [1, 3, 5].map((i) =>
          parseInt(w.ink_colour.slice(i, i + 2), 16)
        ) as RGB
        if (distance(ink, c) > 35) continue
        for (
          let y = Math.floor(w.box.y);
          y < Math.min(height, Math.ceil(w.box.y + w.box.height));
          y++
        )
          for (
            let x = Math.floor(w.box.x);
            x < Math.min(width, Math.ceil(w.box.x + w.box.width));
            x++
          )
            glyphMask[y * width + x] = 1
      }
    const channel = c
      .map((v, i) => Math.abs(v - base[i]))
      .reduce((best, n, i, array) => (n > array[best] ? i : best), 0)
    const blended = (pixel: RGB) => {
      if (Math.max(...c) - Math.min(...c) < 35 || distance(c, base) < 40)
        return false
      const alpha =
        (pixel[channel] - base[channel]) / (c[channel] - base[channel])
      return (
        alpha >= 0.15 &&
        alpha <= 1.05 &&
        distance(pixel, base.map((v, i) => v + (c[i] - v) * alpha) as RGB) < 14
      )
    }
    for (let p = 0; p < mask.length; p++)
      if (distance(rgbAt(data, p), c) < 20 || blended(rgbAt(data, p)))
        mask[p] = 1
    const components = pixelComponents(
      mask,
      width,
      height,
      Math.max(8, Math.round(width * height * 0.00003))
    )
    for (const component of components) {
      const { box, pixels } = component,
        area = pixels.length,
        occupancy = area / (box.width * box.height)
      const background = box.width > width * 0.9 && box.height > height * 0.75
      const band =
        box.width > width * 0.6 && box.width > box.height * 4 && occupancy > 0.2
      // Glyphs already covered by OCR are text, not duplicate decorative shapes.
      if (pixels.filter((p) => glyphMask[p]).length / pixels.length > 0.75)
        continue
      const rule =
        occupancy > 0.7 &&
        ((box.width >= 24 && box.height <= 3) ||
          (box.height >= 24 && box.width <= 3))
      const thin =
        ((box.width > 18 && box.height >= 3) ||
          (box.height > 18 && box.width >= 3)) &&
        occupancy < 0.5 &&
        box.width * box.height < width * height * 0.08
      const bar =
        box.width >= 24 &&
        box.height >= 10 &&
        box.width > box.height * 2 &&
        occupancy > 0.35
      if (
        !background &&
        !rule &&
        !bar &&
        !band &&
        !(occupancy > 0.65 && box.width >= 12 && box.height >= 8) &&
        !thin
      )
        continue
      if (serial >= 600) {
        warnings.push('Colour-region limit reached')
        break
      }
      const id = sectionId + ':shape:' + serial++,
        rotation =
          box.width > box.height * 3 ? componentRotation(pixels, width) : 0
      let path: string | null = null
      try {
        path = contourPath(pixels, width, height, 1, !thin)
      } catch {
        warnings.push('Contour needs subdivision: ' + id)
      }
      if (path && path.length > 32000) {
        path = null
        warnings.push('Contour exceeds path limit: ' + id)
      }
      const shape: TracedCloneShape = {
        id,
        element_id: id,
        bbox: box,
        type: 'contour',
        path,
        fill_rule: 'nonzero',
        colour: colour(c),
        rotation_deg: rotation,
        gradient: null,
        max_simplification_error_px: 1,
        pixel_area: area,
        confidence: background ? 0.9 : thin ? 0.7 : 0.8
      }
      shapes.push(shape)
      elements.push({
        id,
        bbox: box,
        kind_guess: thin || rule ? 'line' : 'shape',
        ocr_text: '',
        confidence: shape.confidence,
        est_font_px: null,
        colours: [shape.colour],
        rotation_deg: rotation,
        corner_radius: estimateCornerRadius(
          { pixels, box, colour: c, area },
          width
        ),
        border: null,
        subject_coverage: null,
        subject_centre: null,
        words: [],
        measured: true,
        provenance: 'colour-region',
        shape_id: id
      })
      if (!background && (occupancy > 0.65 || band || bar))
        for (const p of pixels) flatMask[p] = 1
    }
  }
  // Remove measured text/flat shapes; the remaining connected high-variation pixels are image candidates.
  const base = colours[0] ?? [255, 255, 255],
    foreground = new Uint8Array(width * height)
  for (let p = 0; p < foreground.length; p++) {
    const rgb = rgbAt(data, p),
      hd = Math.abs(hue(rgb) - hue(base)),
      sameHue =
        Math.max(...base) - Math.min(...base) > 40 &&
        Math.max(...rgb) - Math.min(...rgb) > 20 &&
        Math.min(hd, 360 - hd) < 18
    if (!textMask[p] && !flatMask[p] && distance(rgb, base) > 24 && !sameHue)
      foreground[p] = 1
  }
  for (const component of pixelComponents(foreground, width, height, 100)) {
    const { box, pixels } = component
    if (
      box.width < 25 ||
      box.height < 35 ||
      pixels.length / (box.width * box.height) < 0.08
    )
      continue
    if (elements.length >= 1400) {
      warnings.push('Image candidate limit reached')
      break
    }
    const mean = pixels
      .reduce(
        (sum, p) => {
          const rgb = rgbAt(data, p)
          return sum.map((n, i) => n + rgb[i]) as RGB
        },
        [0, 0, 0] as RGB
      )
      .map((n) => n / pixels.length) as RGB
    const variance =
      pixels.reduce((n, p) => n + distance(rgbAt(data, p), mean) ** 2, 0) /
      pixels.length
    if (variance < 450) continue
    const id = sectionId + ':image:' + serial++,
      centre = pixels.reduce(
        (a, p) => ({ x: a.x + (p % width), y: a.y + Math.floor(p / width) }),
        { x: 0, y: 0 }
      )
    elements.push({
      id,
      bbox: box,
      kind_guess: 'image',
      ocr_text: '',
      confidence: 0.7,
      est_font_px: null,
      colours: [colour(mean)],
      rotation_deg: null,
      corner_radius: null,
      border: null,
      subject_coverage: pixels.length / (box.width * box.height),
      subject_centre: {
        x: centre.x / pixels.length,
        y: centre.y / pixels.length
      },
      words: [],
      measured: true,
      provenance: 'foreground-component',
      shape_id: null
    })
  }
  // Faint antialiased strokes need local contrast; a global colour threshold can miss their centres.
  const strokeSeed = new Uint8Array(width * height),
    joined = new Uint8Array(width * height)
  for (let y = 3; y < height - 3; y++)
    for (let x = 3; x < width - 3; x++) {
      const p = y * width + x
      if (textMask[p]) continue
      const corners = [
        rgbAt(data, (y - 3) * width + x - 3),
        rgbAt(data, (y - 3) * width + x + 3),
        rgbAt(data, (y + 3) * width + x - 3),
        rgbAt(data, (y + 3) * width + x + 3)
      ]
      const average = [0, 1, 2].map(
        (c) => corners.map((rgb) => rgb[c]).sort((a, b) => a - b)[2]
      ) as RGB
      if (
        corners.filter((c) => distance(c, average) < 18).length < 2 ||
        distance(rgbAt(data, p), average) < 14
      )
        continue
      strokeSeed[p] = 1
      for (let dy = -2; dy <= 2; dy++)
        for (let dx = -2; dx <= 2; dx++) joined[(y + dy) * width + x + dx] = 1
    }
  for (const component of pixelComponents(joined, width, height, 15)) {
    const pixels = component.pixels.filter((p) => strokeSeed[p])
    if (pixels.length < 10) continue
    const bounds = pixels.reduce(
        (b, p) => ({
          left: Math.min(b.left, p % width),
          right: Math.max(b.right, p % width),
          top: Math.min(b.top, Math.floor(p / width)),
          bottom: Math.max(b.bottom, Math.floor(p / width))
        }),
        { left: width, right: 0, top: height, bottom: 0 }
      ),
      x = bounds.left,
      y = bounds.top,
      bbox = {
        x,
        y,
        width: bounds.right - x + 1,
        height: bounds.bottom - y + 1
      }
    if (
      bbox.width < 18 ||
      bbox.height < 6 ||
      bbox.width > 160 ||
      bbox.height > 120 ||
      pixels.length / (bbox.width * bbox.height) > 0.5
    )
      continue
    const area = bbox.width * bbox.height
    if (
      elements.some(
        (e) =>
          e.kind_guess === 'image' &&
          Math.max(
            0,
            Math.min(bbox.x + bbox.width, e.bbox.x + e.bbox.width) -
              Math.max(bbox.x, e.bbox.x)
          ) *
            Math.max(
              0,
              Math.min(bbox.y + bbox.height, e.bbox.y + e.bbox.height) -
                Math.max(bbox.y, e.bbox.y)
            ) >
            area * 0.9
      )
    )
      continue
    let path: string
    try {
      path = contourPath(pixels, width, height, 0.6)
    } catch {
      continue
    }
    if (path.length > 32000) continue
    const id = sectionId + ':stroke:' + serial++,
      rgb = pixels
        .reduce((sum, p) => sum.map((n, c) => n + data[p * 3 + c]) as RGB, [
          0, 0, 0
        ] as RGB)
        .map((n) => n / pixels.length) as RGB
    shapes.push({
      id,
      element_id: id,
      bbox,
      type: 'contour',
      path,
      fill_rule: 'nonzero',
      colour: colour(rgb),
      rotation_deg: null,
      gradient: null,
      max_simplification_error_px: 0.6,
      pixel_area: pixels.length,
      confidence: 0.7
    })
    elements.push({
      id,
      bbox,
      kind_guess: 'line',
      ocr_text: '',
      confidence: 0.7,
      est_font_px: null,
      colours: [colour(rgb)],
      rotation_deg: null,
      corner_radius: null,
      border: null,
      subject_coverage: null,
      subject_centre: null,
      words: [],
      measured: true,
      provenance: 'colour-region',
      shape_id: id
    })
  }
  for (const shape of gradientBands(
    data,
    width,
    height,
    sectionId,
    serial,
    warnings
  )) {
    shapes.push(shape)
    elements.push({
      id: shape.element_id,
      bbox: shape.bbox,
      kind_guess: 'shape',
      ocr_text: '',
      confidence: shape.confidence,
      est_font_px: null,
      colours: shape.gradient!.stops.map((s) => s.colour),
      rotation_deg: 0,
      corner_radius: null,
      border: null,
      subject_coverage: null,
      subject_centre: null,
      words: [],
      measured: true,
      provenance: 'colour-region',
      shape_id: shape.id
    })
  }
  const grouped = groupMeasuredComponents(elements, shapes, width)
  return detectedSectionSchema.parse({
    version: cloneMeasurementVersion,
    section_id: sectionId,
    source_digest: imageDigest(bytes),
    width,
    height,
    elements: grouped.elements,
    shapes: grouped.shapes.map((s) => ({
      ...s,
      path_space: 'section',
      path_transform_rotation_deg: 0
    })),
    raw_elements: elements,
    warnings,
    coverage_certified: false
  })
}
