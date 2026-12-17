import { createHash } from 'node:crypto'
import sharp from 'sharp'
import type { CanvasBox } from './geometry'
import type { V9Reference } from './run'

type Rgb = readonly [number, number, number]
type OcrWord = { text: string; box: CanvasBox }
type Run = { left: number; right: number; component: Component }
type Component = {
  left: number
  right: number
  top: number
  bottom: number
  area: number
  parent?: Component
}

const delta = (a: Rgb, b: Rgb) =>
  Math.max(...a.map((value, i) => Math.abs(value - b[i]!)))
const hex = (rgb: Rgb) =>
  '#' + rgb.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')

function root(component: Component): Component {
  let value = component
  while (value.parent) value = value.parent
  if (value !== component) component.parent = value
  return value
}

/** Connected foreground regions against the local edge colour. The output is
 * measured evidence for the mapper. Artwork and joined shapes can share a box. */
function measuredShapes(
  width: number,
  height: number,
  pixel: (x: number, y: number) => Rgb
) {
  const all: Component[] = []
  let previous: Run[] = []
  for (let y = 0; y < height; y++) {
    const edge = pixel(3, y)
    const other = pixel(width - 4, y)
    const sameBackground = delta(edge, other) <= 10
    const segments: Run[] = []
    if (sameBackground) {
      for (let x = 0; x < width;) {
        if (delta(pixel(x, y), edge) < 32) {
          x++
          continue
        }
        const left = x
        while (x < width && delta(pixel(x, y), edge) >= 32) x++
        if (x - left < 4) continue
        const right = x
        const joined = previous
          .filter((last) => last.left < right && left < last.right)
          .map((last) => root(last.component))
        const component = joined[0] ?? {
          left,
          right,
          top: y,
          bottom: y + 1,
          area: 0
        }
        if (!joined.length) all.push(component)
        for (const neighbour of new Set(joined)) {
          if (neighbour === component) continue
          component.left = Math.min(component.left, neighbour.left)
          component.right = Math.max(component.right, neighbour.right)
          component.top = Math.min(component.top, neighbour.top)
          component.area += neighbour.area
          neighbour.parent = component
        }
        component.left = Math.min(left, component.left)
        component.right = Math.max(right, component.right)
        component.bottom = y + 1
        component.area += right - left
        segments.push({ left, right, component })
      }
    }
    previous = segments
  }
  return all
    .filter((c) => !c.parent)
    .flatMap((c) => {
      const w = c.right - c.left
      const h = c.bottom - c.top
      if (w < 38 || h < 14 || c.area < w * h * 0.38 || w >= width - 4) return []
      const mid = Math.floor((c.left + c.right) / 2)
      const near = Math.max(2, Math.floor(h / 8))
      return [
        {
          box: { x: c.left, y: c.top, w, h },
          fill: {
            top: hex(pixel(mid, c.top + near)),
            bottom: hex(pixel(mid, c.bottom - 1 - near))
          },
          coverage: c.area / (w * h)
        }
      ]
    })
}

export async function captureV9Image(
  bytes: Uint8Array,
  canvasWidth: number,
  ocr: (image: Uint8Array) => Promise<readonly OcrWord[]>
) {
  if (!Number.isInteger(canvasWidth) || canvasWidth < 100 || canvasWidth > 1200)
    throw new Error(
      'Supply the image’s original design width in canvas pixels.'
    )
  const image = sharp(bytes, { limitInputPixels: 60_000_000 })
  const meta = await image.metadata()
  if (
    !meta.width ||
    !meta.height ||
    !['png', 'jpeg'].includes(meta.format) ||
    (meta.pages ?? 1) > 1
  )
    throw new Error('The image-only reference must be one PNG or JPEG.')
  const normal = await image
    .autoOrient()
    .flatten({ background: '#ffffff' })
    .png()
    .toBuffer({ resolveWithObject: true })
  const scale = normal.info.width / canvasWidth
  const canvasHeight = Math.round(normal.info.height / scale)
  if (canvasHeight > 20000 || canvasHeight < 16)
    throw new Error(
      'The image-only reference is outside the supported canvas height.'
    )
  const { data } = await sharp(normal.data)
    .resize(canvasWidth, canvasHeight)
    .removeAlpha()
    .toColourspace('srgb')
    .raw()
    .toBuffer({ resolveWithObject: true })
  const pixel = (x: number, y: number): Rgb => {
    const index = (y * canvasWidth + x) * 3
    return [data[index]!, data[index + 1]!, data[index + 2]!]
  }
  const colourRows = []
  const cuts = []
  let previous: Rgb[] | null = null
  for (let y = 0; y < canvasHeight; y++) {
    const samples = [
      3,
      Math.round(canvasWidth * 0.1),
      Math.round(canvasWidth * 0.25),
      Math.round(canvasWidth * 0.75),
      canvasWidth - 4
    ].map((x) => pixel(x, y))
    if (
      previous &&
      samples.every((value, index) => delta(value, previous![index]!) >= 32)
    )
      cuts.push({ y, before: hex(previous[0]!), after: hex(samples[0]!) })
    previous = samples
    if (y % 8 === 0)
      colourRows.push(
        Array.from({ length: Math.ceil(canvasWidth / 8) }, (_, index) =>
          hex(pixel(index * 8, y)).slice(1)
        ).join(' ')
      )
  }
  const words = (await ocr(normal.data)).map((word) => ({
    ...word,
    box: {
      x: word.box.x / scale,
      y: word.box.y / scale,
      w: word.box.w / scale,
      h: word.box.h / scale
    }
  }))
  const reference: V9Reference = {
    digest: createHash('sha256')
      .update(normal.data)
      .update(String(canvasWidth))
      .digest('hex'),
    reference_type: 'image',
    capture_scale: scale,
    canvas_width_px: canvasWidth,
    total_height_px: canvasHeight,
    evidence: {
      shapes: measuredShapes(canvasWidth, canvasHeight, pixel),
      colour_samples: { step_px: 8, rows: colourRows },
      likely_cuts: cuts,
      words
    },
    images: [{ mediaType: 'image/png', base64: normal.data.toString('base64') }]
  }
  return { reference, bytes: normal.data }
}

export async function cutV9Section(
  screenshot: Buffer,
  bounds: { top_px: number; bottom_px: number },
  scale: number
) {
  const image = sharp(screenshot, { limitInputPixels: 60_000_000 })
  const meta = await image.metadata()
  const y = Math.max(0, Math.round((bounds.top_px - 40) * scale))
  const bottom = Math.min(
    meta.height!,
    Math.round((bounds.bottom_px + 40) * scale)
  )
  if (scale <= 0 || y >= bottom || !meta.width)
    throw new Error('Invalid reference section crop.')
  const png = await image
    .extract({ left: 0, top: y, width: meta.width, height: bottom - y })
    .png()
    .toBuffer()
  return {
    evidence: { top_px: y / scale, bottom_px: bottom / scale },
    images: [
      { mediaType: 'image/png' as const, base64: png.toString('base64') }
    ]
  }
}
