import sharp from 'sharp'
import type { MeasuredReferenceSection } from './clone-measure-reference'
import type { MeasuredReferenceAnalysis } from './clone-reference-analysis-schema'
/** A measured ribbon plane supplies a candidate angle; actual word ink must agree before text inherits it. */
export async function cloneTextGeometry(
  section: MeasuredReferenceSection,
  analysis: MeasuredReferenceAnalysis
) {
  const measurement = structuredClone(section.measurement),
    { data, info } = await sharp(section.png)
      .flatten({ background: '#ffffff' })
      .removeAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true })
  const ribbons = analysis.elements
    .filter((e) => e.role === 'ribbon_banner' && !e.text)
    .map((e) => measurement.elements.find((m) => m.id === e.id)!)
    .filter(
      (e) =>
        e &&
        e.rotation_deg !== null &&
        Math.abs(e.rotation_deg) > 1 &&
        Math.abs(e.rotation_deg) < 20
    )
  for (const ribbon of ribbons) {
    const b = ribbon.bbox,
      angle = ribbon.rotation_deg!,
      a = (angle * Math.PI) / 180,
      c = Math.cos(a),
      s = Math.sin(a),
      texts = analysis.elements
        .filter((e) => e.text?.live)
        .map((e) => measurement.elements.find((m) => m.id === e.id)!)
        .filter(
          (e) =>
            e &&
            e.words.length &&
            e.words.every(
              (w) =>
                w.box.y >= b.y - 4 &&
                w.box.y + w.box.height <= b.y + b.height + 4 &&
                w.box.x >= b.x - 4 &&
                w.box.x + w.box.width <= b.x + b.width + 4
            )
        )
    const entries = []
    for (const e of texts)
      for (const word of e.words) {
        const ink = [1, 3, 5].map((i) =>
            parseInt(word.ink_colour.slice(i, i + 2), 16)
          ),
          v: number[] = []
        for (
          let y = Math.max(0, Math.floor(word.box.y));
          y < Math.min(info.height, Math.ceil(word.box.y + word.box.height));
          y++
        )
          for (
            let x = Math.max(0, Math.floor(word.box.x));
            x < Math.min(info.width, Math.ceil(word.box.x + word.box.width));
            x++
          ) {
            const p = (y * info.width + x) * 3
            if (Math.hypot(...ink.map((n, i) => data[p + i] - n)) < 35)
              v.push(-x * s + y * c)
          }
        if (v.length < 8) continue
        let low = Infinity,
          high = -Infinity
        for (const n of v) {
          low = Math.min(low, n)
          high = Math.max(high, n)
        }
        entries.push({ word, height: high - low + 1, baseline: high })
      }
    if (entries.length < 3) continue
    const baselines = entries.map((e) => e.baseline).sort((a, b) => a - b),
      baseline = baselines[Math.floor(baselines.length / 2)]
    if (
      entries.filter((e) => Math.abs(e.baseline - baseline) <= 5).length <
      entries.length * 0.75
    )
      continue
    for (const e of texts) {
      e.rotation_deg = angle
      for (const w of e.words) {
        const entry = entries.find((e) => e.word.id === w.id)
        if (entry) w.cap_height_px = entry.height
      }
      e.est_font_px = Math.max(...e.words.map((w) => w.cap_height_px)) / 0.72
    }
  }
  return { ...section, measurement }
}
/** Position native text by its rotated glyph ink, rather than rotating an already axis-aligned source box. */
export function rotatedCloneInkPosition(
  box: { x: number; y: number },
  offset: { x: number; y: number },
  ink: { width: number; height: number },
  angle: number
) {
  const a = (angle * Math.PI) / 180,
    c = Math.cos(a),
    s = Math.sin(a),
    points = [
      [offset.x, offset.y],
      [offset.x + ink.width, offset.y],
      [offset.x, offset.y + ink.height],
      [offset.x + ink.width, offset.y + ink.height]
    ].map(([x, y]) => ({ x: x * c - y * s, y: x * s + y * c }))
  return {
    x: box.x - Math.min(...points.map((p) => p.x)),
    y: box.y - Math.min(...points.map((p) => p.y))
  }
}
