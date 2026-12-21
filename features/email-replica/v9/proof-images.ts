import sharp from 'sharp'
import type { V9Section } from './contracts'

const escape = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) =>
      ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&apos;'
      })[c]!
  )

/** All coordinates use canvas CSS pixels. Both rasters must represent the
 * same section and density; a size discrepancy stays visible as a failure. */
export async function v9ProofImages(
  reference: Buffer,
  redraw: Buffer,
  section: V9Section
) {
  const raw = (bytes: Buffer) =>
    sharp(bytes, { limitInputPixels: 32_000_000 })
      .flatten({ background: '#ffffff' })
      .removeAlpha()
      .toColourspace('srgb')
      .raw()
      .toBuffer({ resolveWithObject: true })
  const [a, b] = await Promise.all([raw(reference), raw(redraw)])
  const { width, height } = a.info
  if (b.info.width !== width || b.info.height !== height)
    throw new Error(
      'The map redraw does not have the same raster dimensions as the reference crop.'
    )
  const scale = width / section.canvas_width_px
  if (Math.abs(height / scale - section.height_px) > 1 / scale)
    throw new Error(
      'The reference crop does not have the measured section height.'
    )
  const overlay = Buffer.alloc(a.data.length)
  const heat = Buffer.alloc(a.data.length)
  let total = 0
  let changed = 0
  for (let i = 0; i < overlay.length; i += 3) {
    let difference = 0
    for (let offset = 0; offset < 3; offset++) {
      const j = i + offset
      overlay[j] = Math.round((a.data[j]! + b.data[j]!) / 2)
      difference = Math.max(difference, Math.abs(a.data[j]! - b.data[j]!))
    }
    heat[i] = Math.min(255, difference * 4)
    total += difference
    if (difference) changed++
  }
  const label = (
    id: string,
    box: { x: number; y: number; w: number; h: number }
  ) => {
    const coordinates = [box.x, box.y, box.w, box.h]
    if (coordinates.some((v) => !Number.isFinite(v) || Math.abs(v) > 20000))
      throw new Error(
        'The mapped node is outside the diagnostic coordinate range.'
      )
    return `<rect x="${box.x}" y="${box.y}" width="${box.w}" height="${box.h}" fill="none" stroke="#00fbff" stroke-width="1"/><text x="${box.x + 2}" y="${box.y + 12}" fill="#111111" stroke="#ffffff" stroke-width="0.2" font-size="10">${escape(id)}</text>`
  }
  const boxes: string[] = []
  const walk = (nodes: V9Section['nodes']) => {
    for (const node of nodes) {
      boxes.push(label(node.id, node.box_px))
      walk(node.children ?? [])
    }
  }
  walk(section.nodes)
  for (const layer of section.layers)
    boxes.push(label(layer.id, layer.reach_px))
  const outlines = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${section.canvas_width_px} ${height / scale}">${boxes.join('')}</svg>`
  )
  const opts = { raw: { width, height, channels: 3 as const } }
  const [blended, heatmap, labelled] = await Promise.all([
    sharp(overlay, opts).png().toBuffer(),
    sharp(heat, opts).png().toBuffer(),
    sharp(reference)
      .composite([{ input: outlines }])
      .png()
      .toBuffer()
  ])
  return {
    similarity: 100 * (1 - total / (width * height * 255)),
    changedPixels: changed,
    render: redraw,
    overlay: blended,
    heatmap,
    labelled
  }
}
