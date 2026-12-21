import sharp from 'sharp'
import { parseFragment, type DefaultTreeAdapterTypes } from 'parse5'
import type { V9Art } from './contracts'

type CropPlan = V9Art['images'][number]['crop_plan']
const scale = 3
const maxPixels = 60_000_000

function size(width: number, height: number) {
  const w = Math.round(width * scale)
  const h = Math.round(height * scale)
  if (
    !Number.isFinite(w) ||
    !Number.isFinite(h) ||
    w <= 0 ||
    h <= 0 ||
    w * h > maxPixels
  )
    throw new Error('The asset exceeds the supported 3× raster size.')
  return { w, h }
}

function fadeSvg(
  w: number,
  h: number,
  fade: NonNullable<CropPlan['fade_edge']>
) {
  const axis = {
    top: ['0%', '100%', '0%', '0%'],
    bottom: ['0%', '0%', '0%', '100%'],
    left: ['100%', '0%', '0%', '0%'],
    right: ['0%', '0%', '100%', '0%']
  }[fade.edge]
  if (
    !axis ||
    !/^#[\da-f]{6}$/i.test(fade.to) ||
    !(fade.from_pct >= 0 && fade.from_pct <= 100)
  )
    throw new Error('The asset fade has an invalid edge, colour or stop.')
  return Buffer.from(
    `<svg width="${w}" height="${h}" xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="fade" x1="${axis[0]}" y1="${axis[1]}" x2="${axis[2]}" y2="${axis[3]}"><stop offset="${fade.from_pct}%" stop-color="${fade.to}" stop-opacity="0"/><stop offset="100%" stop-color="${fade.to}"/></linearGradient></defs><rect width="${w}" height="${h}" fill="url(#fade)"/></svg>`
  )
}

export async function cropV9Asset(
  bytes: Uint8Array,
  plan: CropPlan,
  mask?: { kind: 'circle' } | { kind: 'path'; d: string }
) {
  const { w, h } = size(plan.slot_box_px.w, plan.slot_box_px.h)
  if (
    !Number.isFinite(plan.zoom) ||
    plan.zoom < 1 ||
    ![plan.focal_point.x, plan.focal_point.y].every((v) => v >= 0 && v <= 1)
  )
    throw new Error('The asset crop requires a valid zoom and focal point.')
  const source = await sharp(bytes, { limitInputPixels: maxPixels })
    .autoOrient()
    .png()
    .toBuffer({ resolveWithObject: true })
  const cover =
    Math.max(w / source.info.width, h / source.info.height) * plan.zoom
  const width = Math.ceil(source.info.width * cover)
  const height = Math.ceil(source.info.height * cover)
  if (width * height > maxPixels)
    throw new Error('The requested zoom exceeds the asset crop limit.')
  const x = Math.round(
    Math.max(0, Math.min(width - w, width * plan.focal_point.x - w / 2))
  )
  const y = Math.round(
    Math.max(0, Math.min(height - h, height * plan.focal_point.y - h / 2))
  )
  const cropped = await sharp(source.data)
    .resize(width, height, { fit: 'fill' })
    .extract({ left: x, top: y, width: w, height: h })
    .png()
    .toBuffer()
  let image = plan.fade_edge
    ? await sharp(cropped)
        .composite([{ input: fadeSvg(w, h, plan.fade_edge) }])
        .png()
        .toBuffer()
    : cropped
  if (mask) {
    if (
      mask.kind === 'path' &&
      !/^[Mm][MmLlHhVvCcSsQqTtAaZz\d\s,.+eE-]*$/.test(mask.d)
    )
      throw new Error('The asset mask must be a standalone SVG path.')
    const view = `0 0 ${plan.slot_box_px.w} ${plan.slot_box_px.h}`
    const shape =
      mask.kind === 'circle'
        ? `<circle cx="${plan.slot_box_px.w / 2}" cy="${plan.slot_box_px.h / 2}" r="${Math.min(plan.slot_box_px.w, plan.slot_box_px.h) / 2}"/>`
        : `<path d="${mask.d}"/>`
    image = await sharp(image)
      .ensureAlpha()
      .composite([
        {
          input: Buffer.from(
            `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="${view}">${shape}</svg>`
          ),
          blend: 'dest-in'
        }
      ])
      .png()
      .toBuffer()
  }
  return image
}

/** v9 vectors are simple local shapes. Rasterizing must never load a file,
 * fetch a URL, interpret HTML, or include a model-supplied external reference. */
export function validateStandaloneVector(svg: string) {
  if (/<!|<\?|\burl\s*\(|&[#\w]+;/i.test(svg))
    throw new Error('The vector requires standalone SVG.')
  const tags = new Set([
    'svg',
    'g',
    'path',
    'rect',
    'circle',
    'ellipse',
    'polygon',
    'polyline',
    'line'
  ])
  const attrs = new Set([
    'xmlns',
    'viewBox',
    'width',
    'height',
    'd',
    'x',
    'y',
    'x1',
    'x2',
    'y1',
    'y2',
    'cx',
    'cy',
    'r',
    'rx',
    'ry',
    'points',
    'fill',
    'stroke',
    'stroke-width',
    'stroke-linecap',
    'stroke-linejoin',
    'fill-rule',
    'opacity',
    'fill-opacity',
    'stroke-opacity',
    'transform'
  ])
  const doc = parseFragment(svg)
  const walk = (n: DefaultTreeAdapterTypes.ChildNode) => {
    if (n.nodeName === '#text' && 'value' in n && !n.value.trim()) return
    if (
      !('tagName' in n) ||
      n.namespaceURI !== 'http://www.w3.org/2000/svg' ||
      !tags.has(n.tagName) ||
      n.attrs.some(
        (a) => !attrs.has(a.name) || (a.prefix && a.name !== 'xmlns')
      )
    )
      throw new Error('The vector contains unsupported markup.')
    n.childNodes.forEach(walk)
  }
  doc.childNodes.forEach(walk)
  const roots = doc.childNodes.filter((n) => 'tagName' in n)
  if (roots.length !== 1 || roots[0]!.nodeName !== 'svg')
    throw new Error('The vector must have one SVG root.')
}

export async function rasterizeV9Vector(
  svg: string,
  width: number,
  height: number
) {
  const { w, h } = size(width, height)
  validateStandaloneVector(svg)
  return sharp(Buffer.from(svg), { limitInputPixels: maxPixels, density: 216 })
    .resize(w, h, { fit: 'fill' })
    .png()
    .toBuffer()
}
