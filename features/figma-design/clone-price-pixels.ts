import sharp from 'sharp'
import { pixelComponents, type DetectedCloneSection } from './clone-detection'
import type { MeasuredReferenceAnalysis } from './clone-reference-analysis-schema'
import type { CloneBox } from './clone-quality'
const union = (boxes: CloneBox[]) => {
  const x = Math.min(...boxes.map((b) => b.x)),
    y = Math.min(...boxes.map((b) => b.y))
  return {
    x,
    y,
    width: Math.max(...boxes.map((b) => b.x + b.width)) - x,
    height: Math.max(...boxes.map((b) => b.y + b.height)) - y
  }
}
/** Price baselines come from connected ink pixels, never model coordinates or OCR number guesses. */
export async function measureClonePriceParts(
  png: Buffer,
  measurement: DetectedCloneSection,
  analysis: MeasuredReferenceAnalysis
) {
  const { data, info } = await sharp(png)
    .flatten({ background: '#ffffff' })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
  const elements = measurement.elements.map((e) => ({ ...e }))
  for (const semantic of analysis.elements.filter((e) => e.role === 'price')) {
    const e = elements.find((e) => e.id === semantic.id)
    if (
      !e ||
      e.words.length !== 1 ||
      Math.abs(e.rotation_deg ?? 0) > 1 ||
      !e.colours.length
    )
      continue
    const b = e.bbox,
      left = Math.max(0, Math.floor(b.x)),
      top = Math.max(0, Math.floor(b.y)),
      right = Math.min(info.width, Math.ceil(b.x + b.width)),
      bottom = Math.min(info.height, Math.ceil(b.y + b.height)),
      width = right - left,
      height = bottom - top
    const ink = [1, 3, 5].map((i) =>
        parseInt(e.colours[0].slice(i, i + 2), 16)
      ),
      mask = new Uint8Array(width * height)
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        const at = ((top + y) * info.width + left + x) * 3
        if (Math.hypot(...ink.map((c, i) => data[at + i] - c)) < 55)
          mask[y * width + x] = 1
      }
    const components = pixelComponents(mask, width, height, 2),
      maxHeight = Math.max(0, ...components.map((c) => c.box.height)),
      main = components.filter((c) => c.box.height >= maxHeight * 0.8)
    if (maxHeight < 8 || !main.length) continue
    const mainBox = union(main.map((c) => c.box)),
      cents = components.filter(
        (c) =>
          c.box.x >= mainBox.x + mainBox.width &&
          c.box.height < maxHeight * 0.8 &&
          c.box.y + c.box.height < mainBox.y + mainBox.height * 0.8
      )
    // Two smaller raised digits are mandatory; a punctuation mark alone is not superscript evidence.
    if (cents.filter((c) => c.box.height >= maxHeight * 0.35).length < 2)
      continue
    const centsBox = union(cents.map((c) => c.box))
    if (centsBox.width > mainBox.width || centsBox.height < maxHeight * 0.35)
      continue
    e.price_parts = {
      main: { ...mainBox, x: mainBox.x + left, y: mainBox.y + top },
      cents: { ...centsBox, x: centsBox.x + left, y: centsBox.y + top }
    }
  }
  return { ...measurement, elements }
}
