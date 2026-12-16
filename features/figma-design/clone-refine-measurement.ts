import sharp from 'sharp'
import { absorbCloneTextArtifacts } from './clone-text-artifacts'
import type {
  DetectedCloneSection,
  DetectedCloneElement,
  TracedCloneShape,
  CloneOcrLine
} from './clone-detection'
import {
  cloneMeasurementVersion,
  detectCloneSection,
  pixelComponents,
  contourPath
} from './clone-detection'
import { boxIou, type CloneBox } from './clone-quality'
/** Vision proposes search regions; pixel detection supplies the added boxes, paths and colours. */
export async function refineCloneMeasurement(input: {
  png: Buffer
  measurement: DetectedCloneSection
  missed: { bbox: CloneBox; role?: string }[]
  revision: number
  ocr?: (
    id: string,
    png: Buffer,
    options?: { singleLine: boolean }
  ) => Promise<CloneOcrLine[]>
}) {
  const old = input.measurement
  if (
    !Number.isInteger(input.revision) ||
    input.revision < 1 ||
    input.revision > 3
  )
    throw Error('clone_refinement_limit')
  const ocr = old.elements
    .filter((e) => e.words.length)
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
  if (input.ocr)
    for (const [i, missed] of input.missed.slice(0, 24).entries()) {
      if (
        ![
          'headline',
          'badge',
          'eyebrow',
          'subheadline',
          'body',
          'price',
          'compare_at_price',
          'nav_link',
          'footer_text',
          'cta_button',
          'cta_text_link',
          'watermark_text'
        ].includes(missed.role ?? '')
      )
        continue
      const b = missed.bbox,
        left = Math.max(0, Math.floor(b.x) - 8),
        top = Math.max(0, Math.floor(b.y) - 8),
        right = Math.min(old.width, Math.ceil(b.x + b.width) + 8),
        bottom = Math.min(old.height, Math.ceil(b.y + b.height) + 8)
      if (right <= left || bottom <= top) continue
      const local = await input.ocr(
        old.section_id + ':refine:' + input.revision + ':ocr:' + i,
        await sharp(input.png)
          .extract({ left, top, width: right - left, height: bottom - top })
          .png()
          .toBuffer(),
        {
          singleLine: ['price', 'compare_at_price', 'badge'].includes(
            missed.role ?? ''
          )
        }
      )
      for (const line of local) {
        const words = line.words
          .map((w) => ({
            ...w,
            box: { ...w.box, x: w.box.x + left, y: w.box.y + top }
          }))
          .filter(
            (w) =>
              w.confidence >=
                (['price', 'compare_at_price'].includes(missed.role ?? '')
                  ? 0
                  : 0.7) &&
              !ocr.some((o) => o.words.some((p) => boxIou(p.box, w.box) > 0.45))
          )
        if (!words.length) continue
        const x = Math.min(...words.map((w) => w.box.x)),
          y = Math.min(...words.map((w) => w.box.y))
        ocr.push({
          ...line,
          words,
          text: words.map((w) => w.text).join(' '),
          confidence: Math.min(...words.map((w) => w.confidence)),
          box: {
            x,
            y,
            width: Math.max(...words.map((w) => w.box.x + w.box.width)) - x,
            height: Math.max(...words.map((w) => w.box.y + w.box.height)) - y
          }
        })
      }
    }
  const detected = await detectCloneSection(old.section_id, input.png, ocr)
  const close = (a: CloneBox, b: CloneBox) =>
    boxIou(a, b) >= 0.65 ||
    (input.missed.some(
      (m) => m.bbox === b && ['badge', 'price_pill'].includes(m.role ?? '')
    ) &&
      Math.abs(a.x + a.width / 2 - b.x - b.width / 2) <= 24 &&
      Math.abs(a.y + a.height / 2 - b.y - b.height / 2) <= 24 &&
      a.width >= b.width * 0.6 &&
      a.width <= b.width * 1.5 &&
      a.height >= b.height * 0.5 &&
      a.height <= b.height * 1.7) ||
    (a.width >= 24 &&
      a.height <= 3 &&
      b.height <= 4 &&
      Math.abs(a.y - b.y) <= 16 &&
      Math.abs(a.x - b.x) <= 16 &&
      Math.abs(a.width - b.width) <= Math.max(32, b.width * 0.2)) ||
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
  const regions = input.missed.slice(0, 24),
    colourLimit = Math.max(
      1,
      Math.min(
        8,
        Math.floor(
          64000000 / (info.width * info.height * Math.max(1, regions.length))
        )
      )
    )
  for (const [regionIndex, missed] of regions.entries()) {
    const counts = new Map<string, number>(),
      b = missed.bbox
    for (
      let y = Math.max(0, Math.floor(b.y) - 16);
      y < Math.min(info.height, Math.ceil(b.y + b.height) + 16);
      y++
    )
      for (
        let x = Math.max(0, Math.floor(b.x) - 16);
        x < Math.min(info.width, Math.ceil(b.x + b.width) + 16);
        x++
      ) {
        const at = (y * info.width + x) * 3,
          key = [data[at], data[at + 1], data[at + 2]].join(',')
        counts.set(key, (counts.get(key) ?? 0) + 1)
      }
    for (const [colourIndex, [key]] of [...counts]
      .sort((a, b) => b[1] - a[1])
      .slice(0, colourLimit)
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
      input.missed.some(
        (m) =>
          close(e.bbox, m.bbox) ||
          (e.words.length > 0 &&
            e.bbox.x >= m.bbox.x - 8 &&
            e.bbox.y >= m.bbox.y - 8 &&
            e.bbox.x + e.bbox.width <= m.bbox.x + m.bbox.width + 8 &&
            e.bbox.y + e.bbox.height <= m.bbox.y + m.bbox.height + 8)
      ) &&
      !old.elements.some(
        (o) =>
          (e.words.length ? o.words.length > 0 : !o.words.length) &&
          boxIou(o.bbox, e.bbox) >= 0.8
      )
  )
  const elements = [...old.elements],
    shapes = [...old.shapes]
  for (const [i, e] of additions.entries()) {
    const id = old.section_id + ':refine:' + input.revision + '-' + i
    if (e.words.length) {
      if (e.words.some((w) => w.ink_density < 0.01 || w.cap_height_px < 1))
        continue
      const existing = elements.findIndex(
        (o) => !o.words.length && boxIou(o.bbox, e.bbox) >= 0.8
      )
      if (existing >= 0) {
        const prior = elements[existing]
        elements[existing] = {
          ...prior,
          bbox: e.bbox,
          kind_guess: 'text',
          words: e.words,
          ocr_text: e.ocr_text,
          est_font_px: e.est_font_px,
          confidence: e.confidence,
          provenance: 'ocr',
          member_ids: [...(prior.member_ids ?? [prior.id]), e.id]
        }
        continue
      }
    }
    if (
      elements.some(
        (o) =>
          (e.words.length ? o.words.length > 0 : !o.words.length) &&
          boxIou(o.bbox, e.bbox) >= 0.8
      )
    )
      continue
    const shape = candidateShapes.find((s) => s.id === e.shape_id)
    if (
      e.words.length &&
      e.words.some((w) => w.ink_density < 0.01 || w.cap_height_px < 1)
    )
      continue
    if (!e.words.length && !shape?.path) continue
    elements.push({ ...e, id, member_ids: [id], shape_id: shape ? id : null })
    if (shape) shapes.push({ ...shape, id, element_id: id })
  }
  return absorbCloneTextArtifacts(input.png, {
    ...old,
    ...(JSON.stringify(elements) !== JSON.stringify(old.elements)
      ? { version: cloneMeasurementVersion }
      : {}),
    elements,
    shapes,
    raw_elements: [
      ...(old.raw_elements ?? old.elements),
      ...elements.slice(old.elements.length)
    ],
    coverage_certified: false as const
  })
}
