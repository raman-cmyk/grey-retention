import sharp from 'sharp'
import type { NativeInkFit } from './clone-native-text'
/** C4's hashed, actual font render supplies a glyph mask; final native pixels must still contain it. */
export async function cloneGlyphVisibility(input: {
  glyph: Buffer
  render: Buffer
  fit: NativeInkFit
  node: {
    box: { x: number; y: number; width: number; height: number }
    rotation: number
    colours: string[]
  }
}) {
  const glyph = await sharp(input.glyph, { limitInputPixels: 8000000 })
      .flatten({ background: '#ffffff' })
      .removeAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true }),
    render = await sharp(input.render, { limitInputPixels: 8000000 })
      .flatten({ background: '#ffffff' })
      .removeAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true }),
    { node, fit } = input,
    a = (node.rotation * Math.PI) / 180,
    c = Math.cos(a),
    s = Math.sin(a),
    ox = fit.ink.x - fit.offset.x,
    oy = fit.ink.y - fit.offset.y,
    colours = node.colours.map((h) =>
      [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16))
    ),
    points: { x: number; y: number }[] = []
  for (let y = 0; y < glyph.info.height; y++)
    for (let x = 0; x < glyph.info.width; x++) {
      const i = (y * glyph.info.width + x) * 3
      if (Math.max(glyph.data[i], glyph.data[i + 1], glyph.data[i + 2]) < 120)
        points.push({
          x: node.box.x + (x - ox + 0.5) * c - (y - oy + 0.5) * s,
          y: node.box.y + (x - ox + 0.5) * s + (y - oy + 0.5) * c
        })
    }
  if (!points.length || !colours.length) return { share: 0, inkBox: null }
  let left = Infinity,
    top = Infinity,
    right = -Infinity,
    bottom = -Infinity
  const occupied = new Set<number>()
  for (const p of points) {
    left = Math.min(left, p.x)
    top = Math.min(top, p.y)
    right = Math.max(right, p.x)
    bottom = Math.max(bottom, p.y)
    occupied.add(Math.floor(p.y) * render.info.width + Math.floor(p.x))
  }
  const bins = new Map<string, number>()
  for (
    let y = Math.max(0, Math.floor(top) - 2);
    y < Math.min(render.info.height, Math.ceil(bottom) + 3);
    y++
  )
    for (
      let x = Math.max(0, Math.floor(left) - 2);
      x < Math.min(render.info.width, Math.ceil(right) + 3);
      x++
    ) {
      if (occupied.has(y * render.info.width + x)) continue
      const at = (y * render.info.width + x) * 3,
        key = [0, 1, 2].map((i) => render.data[at + i] >> 4).join(',')
      bins.set(key, (bins.get(key) ?? 0) + 1)
    }
  const background = [...bins]
    .sort((a, b) => b[1] - a[1])[0]?.[0]
    .split(',')
    .map((n) => Number(n) * 16 + 8) ?? [255, 255, 255]
  let visible = 0
  for (const p of points) {
    let found = false
    for (let dy = -1; dy <= 1 && !found; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const x = Math.floor(p.x) + dx,
          y = Math.floor(p.y) + dy
        if (x < 0 || y < 0 || x >= render.info.width || y >= render.info.height)
          continue
        const at = (y * render.info.width + x) * 3,
          rgb = [0, 1, 2].map((i) => render.data[at + i])
        if (
          colours.some(
            (colour) =>
              Math.hypot(...colour.map((n, i) => n - rgb[i])) < 60 &&
              Math.hypot(...colour.map((n, i) => n - background[i])) > 28
          )
        ) {
          found = true
          break
        }
      }
    if (found) visible++
  }
  return {
    share: visible / points.length,
    inkBox: {
      x: left,
      y: top,
      width: right - left + 1,
      height: bottom - top + 1
    }
  }
}
