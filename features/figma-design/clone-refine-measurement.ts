import sharp from 'sharp'
import type {
  DetectedCloneSection,
  DetectedCloneElement,
  TracedCloneShape
} from './clone-detection'
import {
  detectCloneSection,
  pixelComponents,
  contourPath
} from './clone-detection'
import { boxIou, type CloneBox } from './clone-quality'
/** Vision proposes search regions; pixel detection supplies the added boxes, paths and colours. */
export async function refineCloneMeasurement(input: {
  png: Buffer
  measurement: DetectedCloneSection
  missed: { bbox: CloneBox }[]
  revision: number
}) {
  const old = input.measurement
  if (
    !Number.isInteger(input.revision) ||
    input.revision < 1 ||
    input.revision > 3
  )
    throw Error('clone_refinement_limit')
  const detected = await detectCloneSection(
    old.section_id,
    input.png,
    old.elements
      .filter((e) => e.kind_guess === 'text')
      .map((e) => ({
        id: e.id,
        box: e.bbox,
        text: e.ocr_text,
        confidence: e.confidence,
        words: e.words.map((w) => ({
          id: w.id,
          text: w.text,
          confidence: w.confidence,
          box: w.box
        }))
      }))
  )
  const close = (a: CloneBox, b: CloneBox) =>
    boxIou(a, b) >= 0.65 ||
    (Math.abs(a.x - b.x) <= 4 &&
      Math.abs(a.y - b.y) <= 4 &&
      Math.abs(a.width - b.width) <= 6 &&
      Math.abs(a.height - b.height) <= 6)
  const { data, info } = await sharp(input.png)
    .flatten({ background: '#ffffff' })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
  const preciseElements: DetectedCloneElement[] = [],
    preciseShapes: TracedCloneShape[] = []
  for (const [regionIndex, missed] of input.missed.entries()) {
    const counts = new Map<string, number>(),
      b = missed.bbox
    for (
      let y = Math.max(0, Math.floor(b.y) - 4);
      y < Math.min(info.height, Math.ceil(b.y + b.height) + 4);
      y++
    )
      for (
        let x = Math.max(0, Math.floor(b.x) - 4);
        x < Math.min(info.width, Math.ceil(b.x + b.width) + 4);
        x++
      ) {
        const at = (y * info.width + x) * 3,
          key = [data[at], data[at + 1], data[at + 2]].join(',')
        counts.set(key, (counts.get(key) ?? 0) + 1)
      }
    for (const [colourIndex, [key]] of [...counts]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .entries()) {
      const rgb = key.split(',').map(Number),
        mask = new Uint8Array(info.width * info.height)
      for (let p = 0; p < mask.length; p++)
        if (rgb.every((n, c) => Math.abs(data[p * 3 + c] - n) <= 3)) mask[p] = 1
      for (const component of pixelComponents(
        mask,
        info.width,
        info.height,
        8
      )) {
        if (!close(component.box, b)) continue
        const id = 'precise:' + regionIndex + ':' + colourIndex,
          colour =
            '#' + rgb.map((n) => n.toString(16).padStart(2, '0')).join('')
        let path: string
        try {
          path = contourPath(component.pixels, info.width, info.height, 0.6)
        } catch {
          continue
        }
        if (path.length > 32000) continue
        preciseElements.push({
          id,
          bbox: component.box,
          kind_guess:
            component.box.height <= 3 || component.box.width <= 3
              ? 'line'
              : 'shape',
          ocr_text: '',
          confidence: 0.9,
          est_font_px: null,
          colours: [colour],
          rotation_deg: 0,
          corner_radius: 0,
          border: null,
          subject_coverage: null,
          subject_centre: null,
          words: [],
          measured: true,
          provenance: 'colour-region',
          shape_id: id
        })
        preciseShapes.push({
          id,
          element_id: id,
          bbox: component.box,
          type: 'contour',
          path,
          fill_rule: 'nonzero',
          colour,
          rotation_deg: 0,
          gradient: null,
          max_simplification_error_px: 0.6,
          pixel_area: component.pixels.length,
          confidence: 0.9,
          path_space: 'section',
          path_transform_rotation_deg: 0
        })
      }
    }
  }
  const candidates = [...preciseElements, ...detected.elements],
    candidateShapes = [...preciseShapes, ...detected.shapes]
  const additions = candidates.filter(
    (e) =>
      input.missed.some((m) => close(e.bbox, m.bbox)) &&
      !old.elements.some((o) => boxIou(o.bbox, e.bbox) >= 0.8)
  )
  const elements = [...old.elements],
    shapes = [...old.shapes]
  for (const [i, e] of additions.entries()) {
    const id = old.section_id + ':refine:' + input.revision + '-' + i
    if (elements.some((o) => boxIou(o.bbox, e.bbox) >= 0.8)) continue
    const shape = candidateShapes.find((s) => s.id === e.shape_id)
    if (e.kind_guess !== 'text' && !shape?.path) continue
    elements.push({ ...e, id, member_ids: [id], shape_id: shape ? id : null })
    if (shape) shapes.push({ ...shape, id, element_id: id })
  }
  return {
    ...old,
    elements,
    shapes,
    raw_elements: [
      ...(old.raw_elements ?? old.elements),
      ...elements.slice(old.elements.length)
    ],
    coverage_certified: false as const
  }
}
