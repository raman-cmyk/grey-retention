import sharp from 'sharp'
import type { MeasuredReferenceSection } from './clone-measure-reference'
import type { MeasuredReferenceAnalysis } from './clone-reference-analysis-schema'
import type { CloneMeasuredObject } from './clone-object-masks'
import { pixelComponents, contourPath } from './clone-detection'
const colour = (hex: string) =>
  [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
/** Refine already-labelled text ink and connectors using original pixels; OCR confidence remains a separate diagnostic. */
export async function recoverCloneSourcePixels(
  section: MeasuredReferenceSection,
  analysis: MeasuredReferenceAnalysis,
  objects: CloneMeasuredObject[]
) {
  const { data, info } = await sharp(section.png)
      .flatten({ background: '#ffffff' })
      .removeAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true }),
    width = info.width,
    height = info.height,
    owned = new Uint8Array(width * height)
  for (const o of objects)
    for (let p = 0; p < owned.length; p++) if (o.mask[p]) owned[p] = 1
  const measurement = structuredClone(section.measurement)
  measurement.elements = measurement.elements.flatMap((e) => {
    if (e.words.length < 2) return [e]
    const words = [...e.words].sort((a, b) => a.box.x - b.box.x),
      groups: (typeof e.words)[] = []
    for (const word of words) {
      const prior = groups.at(-1)?.at(-1),
        graphic =
          !/[\p{L}\p{N}&\p{Sc}]/u.test(word.text) &&
          word.box.width < word.box.height &&
          Math.hypot(
            ...colour(word.ink_colour).map(
              (n, c) => n - colour(words[0].ink_colour)[c]
            )
          ) > 60
      if (
        !prior ||
        word.box.x - prior.box.x - prior.box.width >
          Math.max(40, Math.max(prior.box.height, word.box.height) * 2) ||
        graphic ||
        (!/[\p{L}\p{N}&\p{Sc}]/u.test(prior.text) &&
          prior.box.width < prior.box.height &&
          Math.hypot(
            ...colour(prior.ink_colour).map(
              (n, c) => n - colour(words[0].ink_colour)[c]
            )
          ) > 60)
      )
        groups.push([word])
      else groups.at(-1)!.push(word)
    }
    if (groups.length < 2) return [e]
    return groups.map((words, i) => {
      const x = Math.min(...words.map((w) => w.box.x)),
        y = Math.min(...words.map((w) => w.box.y))
      return {
        ...e,
        id: e.id + ':part:' + i,
        split_from: e.id,
        words,
        ocr_text: words.map((w) => w.text).join(' '),
        bbox: {
          x,
          y,
          width: Math.max(...words.map((w) => w.box.x + w.box.width)) - x,
          height: Math.max(...words.map((w) => w.box.y + w.box.height)) - y
        },
        member_ids: [e.id + ':part:' + i]
      }
    })
  })
  for (const e of measurement.elements) {
    if (!e.words.length) continue
    delete e.text_geometry_verified
    delete e.physical_owners
    let valid = true
    const owners: string[] = []
    for (const word of e.words) {
      const numericRegion =
        word.box.height < 3 || e.recovery_of
          ? analysis.missed
              .filter((m) => m.role === 'compare_at_price')
              .find(
                (m) =>
                  Math.abs(
                    m.bbox.x +
                      m.bbox.width / 2 -
                      word.box.x -
                      word.box.width / 2
                  ) < 24 &&
                  Math.abs(m.bbox.y + m.bbox.height / 2 - word.box.y) < 24
              )
          : null
      const b = numericRegion
          ? {
              x: Math.max(0, numericRegion.bbox.x - 12),
              y: Math.max(0, numericRegion.bbox.y - 12),
              width: numericRegion.bbox.width + 24,
              height: numericRegion.bbox.height + 24
            }
          : word.box,
        ink = colour(word.ink_colour),
        points: number[] = []
      for (
        let y = Math.max(0, Math.floor(b.y));
        y < Math.min(height, Math.ceil(b.y + b.height));
        y++
      )
        for (
          let x = Math.max(0, Math.floor(b.x));
          x < Math.min(width, Math.ceil(b.x + b.width));
          x++
        ) {
          const p = y * width + x
          if (
            !owned[p] &&
            Math.hypot(...ink.map((n, c) => data[p * 3 + c] - n)) < 45
          )
            points.push(p)
        }
      const sourceInk: number[] = []
      for (
        let y = Math.max(0, Math.floor(b.y));
        y < Math.min(height, Math.ceil(b.y + b.height));
        y++
      )
        for (
          let x = Math.max(0, Math.floor(b.x));
          x < Math.min(width, Math.ceil(b.x + b.width));
          x++
        ) {
          const p = y * width + x
          if (Math.hypot(...ink.map((n, c) => data[p * 3 + c] - n)) < 45)
            sourceInk.push(p)
        }
      const owner = objects.find(
        (o) =>
          sourceInk.length >= 4 &&
          sourceInk.filter((p) => {
            if (o.mask[p]) return true
            if (
              analysis.elements.find((s) => s.id === (e.split_from ?? e.id))
                ?.text?.live
            )
              return false
            const x = p % width,
              y = Math.floor(p / width)
            for (let dy = -2; dy <= 2; dy++)
              for (let dx = -2; dx <= 2; dx++)
                if (
                  x + dx >= 0 &&
                  y + dy >= 0 &&
                  x + dx < width &&
                  y + dy < height &&
                  o.mask[(y + dy) * width + x + dx]
                )
                  return true
            return false
          }).length /
            sourceInk.length >
            0.95
      )
      if (owner) owners.push(owner.id)
      if (points.length < 8) {
        valid = false
        continue
      }
      const xs = points.map((p) => p % width),
        ys = points.map((p) => Math.floor(p / width)),
        left = Math.min(...xs),
        top = Math.min(...ys),
        w = Math.max(...xs) - left + 1,
        h = Math.max(...ys) - top + 1,
        density = points.length / (w * h)
      if (
        w < b.width * 0.45 ||
        h < b.height * 0.45 ||
        density < 0.025 ||
        density > 0.85
      ) {
        valid = false
        continue
      }
      word.box = { x: left, y: top, width: w, height: h }
      word.cap_height_px = h
      word.ink_density = density
      if (numericRegion) e.recovery_of = numericRegion.temp_id
    }
    if (owners.length === e.words.length)
      e.physical_owners = [...new Set(owners)]
    if (valid) {
      e.text_geometry_verified = true
      const left = Math.min(...e.words.map((w) => w.box.x)),
        top = Math.min(...e.words.map((w) => w.box.y))
      e.bbox = {
        x: left,
        y: top,
        width: Math.max(...e.words.map((w) => w.box.x + w.box.width)) - left,
        height: Math.max(...e.words.map((w) => w.box.y + w.box.height)) - top
      }
      e.est_font_px = e.bbox.height / 0.72
    }
  }
  for (const e of measurement.elements) {
    if (
      !e.split_from ||
      e.words.length !== 1 ||
      /[\p{L}\p{N}&\p{Sc}]/u.test(e.ocr_text)
    )
      continue
    const word = e.words[0],
      ink = colour(word.ink_colour),
      pixels: number[] = []
    for (
      let y = Math.max(0, Math.floor(word.box.y));
      y < Math.min(height, Math.ceil(word.box.y + word.box.height));
      y++
    )
      for (
        let x = Math.max(0, Math.floor(word.box.x));
        x < Math.min(width, Math.ceil(word.box.x + word.box.width));
        x++
      ) {
        const p = y * width + x
        if (Math.hypot(...ink.map((n, c) => data[p * 3 + c] - n)) < 45)
          pixels.push(p)
      }
    if (pixels.length < 4) continue
    const id = e.id + ':glyph',
      path = contourPath(pixels, width, height, 0.6)
    measurement.shapes.push({
      id,
      element_id: e.id,
      bbox: e.bbox,
      type: 'contour',
      path,
      fill_rule: 'nonzero',
      colour: word.ink_colour,
      rotation_deg: 0,
      gradient: null,
      max_simplification_error_px: 0.6,
      pixel_area: pixels.length,
      confidence: 1,
      path_space: 'section',
      path_transform_rotation_deg: 0
    })
    e.kind_guess = 'shape'
    e.ocr_text = ''
    e.words = []
    e.est_font_px = null
    e.shape_id = id
    e.provenance = 'colour-region'
  }
  for (const missed of analysis.missed.filter((m) =>
    ['badge', 'price_pill', 'cta_button'].includes(m.role)
  )) {
    const b = missed.bbox,
      semantic = analysis.elements.filter((e) => e.role === missed.role),
      palette = semantic.flatMap((e) => {
        const m = measurement.elements.find((m) => m.id === e.id)
        return m &&
          m.bbox.x < b.x + b.width + 16 &&
          m.bbox.x + m.bbox.width > b.x - 16 &&
          m.bbox.y < b.y + b.height + 16 &&
          m.bbox.y + m.bbox.height > b.y - 16
          ? m.colours.map(colour)
          : []
      })
    if (!palette.length) continue
    const mask = new Uint8Array(width * height)
    for (let p = 0; p < mask.length; p++)
      if (
        palette.some(
          (c) => Math.hypot(...c.map((v, i) => data[p * 3 + i] - v)) < 24
        )
      )
        mask[p] = 1
    const part = pixelComponents(mask, width, height, 24)
      .filter(
        (c) =>
          Math.abs(c.box.x + c.box.width / 2 - b.x - b.width / 2) < 24 &&
          Math.abs(c.box.y + c.box.height / 2 - b.y - b.height / 2) < 24 &&
          c.box.width > b.width * 0.6 &&
          c.box.width < b.width * 1.5 &&
          c.box.height > b.height * 0.5 &&
          c.box.height < b.height * 1.7
      )
      .sort((a, b) => b.pixels.length - a.pixels.length)[0]
    if (!part) continue
    const id =
        section.id +
        ':recover:' +
        missed.temp_id.replace(/[^a-zA-Z0-9_-]/g, '_'),
      pathId = id + ':path',
      path = contourPath(part.pixels, width, height, 0.6, true),
      rgb = [0, 1, 2].map((c) =>
        Math.round(
          part.pixels.reduce((n, p) => n + data[p * 3 + c], 0) /
            part.pixels.length
        )
      ),
      hex = '#' + rgb.map((n) => n.toString(16).padStart(2, '0')).join('')
    measurement.shapes.push({
      id: pathId,
      element_id: id,
      bbox: part.box,
      type: 'contour',
      path,
      fill_rule: 'nonzero',
      colour: hex,
      rotation_deg: 0,
      gradient: null,
      max_simplification_error_px: 0.6,
      pixel_area: part.pixels.length,
      confidence: 1,
      path_space: 'section',
      path_transform_rotation_deg: 0
    })
    measurement.elements.push({
      id,
      bbox: part.box,
      kind_guess: 'shape',
      ocr_text: '',
      confidence: 1,
      est_font_px: null,
      colours: [hex],
      rotation_deg: 0,
      corner_radius: null,
      border: null,
      subject_coverage: null,
      subject_centre: null,
      words: [],
      measured: true,
      provenance: 'colour-region',
      shape_id: pathId,
      recovery_of: missed.temp_id
    })
  }
  const hsv = (rgb: number[]) => {
    const hi = Math.max(...rgb),
      lo = Math.min(...rgb),
      d = hi - lo
    return {
      h: d
        ? ((((hi === rgb[0]
            ? (rgb[1] - rgb[2]) / d
            : hi === rgb[1]
              ? (rgb[2] - rgb[0]) / d + 2
              : (rgb[0] - rgb[1]) / d + 4) *
            60) %
            360) +
            360) %
          360
        : 0,
      s: hi ? d / hi : 0
    }
  }
  const border = [0, width - 1, (height - 1) * width, width * height - 1],
    background = [0, 1, 2].map(
      (c) => border.map((p) => data[p * 3 + c]).sort((a, b) => a - b)[2]
    )
  const templates = analysis.elements
    .filter((e) => e.role === 'connector_arrow' && e.shape.path)
    .flatMap((e) =>
      measurement.shapes
        .filter((s) => s.id === e.shape.path)
        .map((s) => colour(s.colour))
    )
  const regions = [
    ...analysis.missed
      .filter((m) => m.role === 'connector_arrow')
      .map((m) => ({
        id:
          section.id + ':recover:' + m.temp_id.replace(/[^a-zA-Z0-9_-]/g, '_'),
        bbox: m.bbox
      })),
    ...analysis.elements
      .filter(
        (e) =>
          e.role === 'connector_arrow' &&
          (!e.shape.path ||
            measurement.elements.find((m) => m.id === e.id)?.words.length)
      )
      .map((e) => ({
        id: e.id,
        bbox: measurement.elements.find((m) => m.id === e.id)!.bbox
      }))
  ]
  if (templates.length)
    for (const region of regions) {
      const b = region.bbox,
        mask = new Uint8Array(width * height)
      for (let p = 0; p < mask.length; p++)
        if (
          !owned[p] &&
          templates.some((c) => {
            const rgb = [0, 1, 2].map((i) => data[p * 3 + i]),
              a = hsv(rgb),
              b = hsv(c),
              delta = Math.abs(a.h - b.h)
            return (
              a.s > 0.045 &&
              Math.min(delta, 360 - delta) < 30 &&
              Math.max(...rgb.map((n, i) => Math.abs(n - background[i]))) > 16
            )
          })
        )
          mask[p] = 1
      const parts = pixelComponents(mask, width, height, 4).filter(
        (c) =>
          c.box.x >= b.x - 24 &&
          c.box.y >= b.y - 24 &&
          c.box.x + c.box.width <= b.x + b.width + 24 &&
          c.box.y + c.box.height <= b.y + b.height + 24 &&
          c.box.x < b.x + b.width + 8 &&
          c.box.y < b.y + b.height + 8 &&
          c.box.x + c.box.width > b.x - 8 &&
          c.box.y + c.box.height > b.y - 8
      )
      if (parts.reduce((n, c) => n + c.pixels.length, 0) < 24) continue
      const pixels = parts.flatMap((c) => c.pixels),
        left = Math.min(...parts.map((c) => c.box.x)),
        top = Math.min(...parts.map((c) => c.box.y)),
        box = {
          x: left,
          y: top,
          width: Math.max(...parts.map((c) => c.box.x + c.box.width)) - left,
          height: Math.max(...parts.map((c) => c.box.y + c.box.height)) - top
        }
      if (
        box.width < 8 ||
        box.height < 5 ||
        pixels.length / (box.width * box.height) > 0.6
      )
        continue
      const id = region.id.slice(0, 110) + ':path',
        rgb = [0, 1, 2].map((c) =>
          Math.round(
            pixels.reduce((n, p) => n + data[p * 3 + c], 0) / pixels.length
          )
        ),
        hex = '#' + rgb.map((n) => n.toString(16).padStart(2, '0')).join(''),
        path = contourPath(pixels, width, height, 0.6)
      if (path.length > 32000) continue
      measurement.shapes.push({
        id,
        element_id: region.id,
        bbox: box,
        type: 'contour',
        path,
        fill_rule: 'nonzero',
        colour: hex,
        rotation_deg: 0,
        gradient: null,
        max_simplification_error_px: 0.6,
        pixel_area: pixels.length,
        confidence: 1,
        path_space: 'section',
        path_transform_rotation_deg: 0
      })
      const priorElement = measurement.elements.find((e) => e.id === region.id)
      const e = {
        ...(priorElement?.split_from
          ? { split_from: priorElement.split_from }
          : {}),
        id: region.id,
        bbox: box,
        kind_guess: 'line' as const,
        ocr_text: '',
        confidence: 1,
        est_font_px: null,
        colours: [hex],
        rotation_deg: 0,
        corner_radius: 0,
        border: null,
        subject_coverage: null,
        subject_centre: null,
        words: [],
        measured: true as const,
        provenance: 'colour-region' as const,
        shape_id: id,
        member_ids: [region.id]
      }
      const i = measurement.elements.findIndex((e) => e.id === region.id)
      if (i >= 0) measurement.elements[i] = e
      else measurement.elements.push(e)
    }
  measurement.elements = [
    ...new Map(measurement.elements.map((e) => [e.id, e])).values()
  ]
  measurement.shapes = [
    ...new Map(measurement.shapes.map((e) => [e.id, e])).values()
  ]
  return { ...section, measurement }
}
