import sharp from 'sharp'
import type { DetectedCloneSection } from './clone-detection'
/** Closed counters inside measured glyphs belong to that text, rather than becoming decorative shapes over replacement words. */
export async function absorbCloneTextArtifacts(
  png: Buffer,
  measurement: DetectedCloneSection
) {
  const { data, info } = await sharp(png, { limitInputPixels: 8000000 })
      .flatten({ background: '#ffffff' })
      .removeAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true }),
    owners = new Map<string, string>()
  for (const element of measurement.elements) {
    if (
      element.words.length ||
      !element.shape_id ||
      element.bbox.width * element.bbox.height > info.width * info.height * 0.1
    )
      continue
    const path = measurement.shapes.find((s) => s.id === element.shape_id)?.path
    if (!path) continue
    const text = measurement.elements.find((t) =>
      t.words.some(
        (w) =>
          element.bbox.x >= w.box.x &&
          element.bbox.y >= w.box.y &&
          element.bbox.x + element.bbox.width <= w.box.x + w.box.width &&
          element.bbox.y + element.bbox.height <= w.box.y + w.box.height &&
          element.bbox.width * element.bbox.height <
            w.box.width * w.box.height * 0.35
      )
    )
    if (!text) continue
    const word = text.words.find(
        (w) =>
          element.bbox.x >= w.box.x &&
          element.bbox.y >= w.box.y &&
          element.bbox.x + element.bbox.width <= w.box.x + w.box.width &&
          element.bbox.y + element.bbox.height <= w.box.y + w.box.height
      )!,
      ink = [1, 3, 5].map((i) => parseInt(word.ink_colour.slice(i, i + 2), 16))
    const mask = await sharp(
      Buffer.from(
        '<svg xmlns="http://www.w3.org/2000/svg" width="' +
          info.width +
          '" height="' +
          info.height +
          '"><path fill="white" d="' +
          path +
          '"/></svg>'
      )
    )
      .ensureAlpha()
      .extractChannel('alpha')
      .raw()
      .toBuffer()
    let boundary = 0,
      enclosed = 0
    for (
      let y = Math.max(1, Math.floor(element.bbox.y));
      y <
      Math.min(
        info.height - 1,
        Math.ceil(element.bbox.y + element.bbox.height)
      );
      y++
    )
      for (
        let x = Math.max(1, Math.floor(element.bbox.x));
        x <
        Math.min(
          info.width - 1,
          Math.ceil(element.bbox.x + element.bbox.width)
        );
        x++
      ) {
        const p = y * info.width + x
        if (
          mask[p] < 128 ||
          (mask[p - 1] >= 128 &&
            mask[p + 1] >= 128 &&
            mask[p - info.width] >= 128 &&
            mask[p + info.width] >= 128)
        )
          continue
        boundary++
        let found = false
        for (let dy = -2; dy <= 2 && !found; dy++)
          for (let dx = -2; dx <= 2; dx++) {
            const xx = x + dx,
              yy = y + dy
            if (xx < 0 || yy < 0 || xx >= info.width || yy >= info.height)
              continue
            const at = (yy * info.width + xx) * 3
            if (ink.every((n, c) => Math.abs(data[at + c] - n) < 45)) {
              found = true
              break
            }
          }
        if (found) enclosed++
      }
    if (boundary && enclosed / boundary >= 0.9) owners.set(element.id, text.id)
  }
  if (!owners.size) return measurement
  return {
    ...measurement,
    elements: measurement.elements
      .filter((e) => !owners.has(e.id))
      .map((e) => ({
        ...e,
        member_ids: [
          ...(e.member_ids ?? [e.id]),
          ...[...owners]
            .filter(([, owner]) => owner === e.id)
            .flatMap(
              ([id]) =>
                measurement.elements.find((x) => x.id === id)?.member_ids ?? [
                  id
                ]
            )
        ]
      }))
  }
}
