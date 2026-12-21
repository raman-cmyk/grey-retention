import type { MeasuredReferenceSection } from './clone-measure-reference'
import type { MeasuredReferenceAnalysis } from './clone-reference-analysis-schema'
import type { CloneMeasuredObject } from './clone-object-masks'
import type { DetectedCloneElement } from './clone-detection'
import { boxIou, type CloneBox } from './clone-quality'
import { bindMeasuredAnalysis } from './clone-reference-validation'
const intersection = (a: CloneBox, b: CloneBox) =>
  Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) *
  Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y))
const distance = (a: CloneBox, b: CloneBox) =>
  Math.hypot(
    a.x + a.width / 2 - b.x - b.width / 2,
    a.y + a.height / 2 - b.y - b.height / 2
  )
const productRoles = new Set(['product_cutout'])
const bareShape = {
  corner_style: 'square' as const,
  path: null,
  fill: 'none' as const,
  gradient: null,
  border: null,
  shadow: null
}
/** A spatially split fragment can keep an existing run's label; amounts and displaced mixed-style fragments require a fresh label. */
export function inheritedCloneFragment(
  measured: DetectedCloneElement,
  analysis: MeasuredReferenceAnalysis
) {
  const parent = analysis.elements.find((e) => e.id === measured.split_from)
  if (!parent?.text || !measured.words.length) return null
  const ids = new Set(measured.words.map((w) => w.id)),
    runs = parent.text.runs.flatMap((r, i) => {
      const words = measured.words.filter((w) => r.word_ids.includes(w.id))
      return words.length
        ? [
            {
              index: i,
              run: {
                ...r,
                text: words.map((w) => w.text).join(' '),
                word_ids: words.map((w) => w.id)
              }
            }
          ]
        : []
    })
  if (runs.reduce((n, r) => n + r.run.word_ids.length, 0) !== ids.size)
    return null
  if (
    !['price', 'compare_at_price'].includes(parent.role) &&
    /^[^\p{L}\p{N}]*[\p{Sc}][0-9.,]+$/u.test(measured.ocr_text.trim())
  )
    return null
  if (
    runs.some(
      (r) =>
        r.index > 0 &&
        r.run.colour.toLowerCase() !== parent.text!.runs[0].colour.toLowerCase()
    )
  )
    return null
  return {
    ...parent,
    id: measured.id,
    group_id: null,
    shape: { ...bareShape },
    text: { ...parent.text, runs: runs.map((r) => r.run) },
    overlaps: [],
    connector: null,
    rotation_deg: measured.rotation_deg
  }
}
/** Keep known semantic labels across code-only refinements; new labels must come from a prior recorded miss or verified physical-product proposal. */
export function rebindCloneSource(
  old: MeasuredReferenceSection,
  next: MeasuredReferenceSection,
  raw: MeasuredReferenceAnalysis,
  objects: CloneMeasuredObject[],
  patches: MeasuredReferenceAnalysis['elements'] = []
) {
  const section = structuredClone({
    ...next,
    png: undefined
  }) as unknown as MeasuredReferenceSection
  section.png = next.png
  const resolvedMisses = new Set<string>()
  const analysis = structuredClone(raw),
    retired = new Map<string, string[]>(),
    newElements = section.measurement.elements
  const covered = (box: CloneBox, mask: Buffer) => {
    let n = 0,
      total = 0
    for (
      let y = Math.max(0, Math.ceil(box.y));
      y < Math.min(next.measurement.height, Math.floor(box.y + box.height));
      y++
    )
      for (
        let x = Math.max(0, Math.ceil(box.x));
        x < Math.min(next.measurement.width, Math.floor(box.x + box.width));
        x++
      ) {
        total++
        if (mask[y * next.measurement.width + x]) n++
      }
    return n / Math.max(1, total)
  }
  const removed = new Set<string>()
  for (const measured of newElements)
    if (measured.physical_owners?.length) {
      removed.add(measured.id)
      retired.set(
        measured.id,
        measured.physical_owners.map((id) => next.id + ':' + id)
      )
    }
  for (const semantic of analysis.elements) {
    const measured = newElements.find((e) => e.id === semantic.id)
    if (!measured) {
      const sourceMembers = old.measurement.elements.find(
        (e) => e.id === semantic.id
      )?.member_ids ?? [semantic.id]
      const owners = newElements.filter(
        (e) =>
          e.split_from === semantic.id ||
          e.member_ids?.includes(semantic.id) ||
          e.member_ids?.some((id) => sourceMembers.includes(id))
      )
      if (
        owners.length &&
        (owners.some((e) => e.split_from === semantic.id) ||
          sourceMembers.every((id) =>
            owners.some((e) => e.member_ids?.includes(id))
          ))
      ) {
        removed.add(semantic.id)
        retired.set(
          semantic.id,
          owners.map((o) => o.id)
        )
      }
      continue
    }
    if (semantic.text && measured.physical_owners?.length) {
      removed.add(semantic.id)
      retired.set(
        semantic.id,
        measured.physical_owners.map((id) => next.id + ':' + id)
      )
      continue
    }
    if (productRoles.has(semantic.role)) {
      const owners = objects
        .filter((o) => intersection(o.box, measured.bbox) > 0)
        .map((o) => next.id + ':' + o.id)
      if (!owners.length)
        throw Error('clone_refined_product_has_no_measured_owner')
      removed.add(semantic.id)
      retired.set(semantic.id, owners)
    } else if (
      (semantic.role === 'other' && semantic.text?.live === false) ||
      semantic.role === 'decorative_shape'
    ) {
      const owner = objects.find((o) => covered(measured.bbox, o.mask) > 0.9)
      if (owner) {
        removed.add(semantic.id)
        retired.set(semantic.id, [next.id + ':' + owner.id])
      }
    }
  }
  // A second OCR observation of a measured connector is component ownership, not extra copy.
  for (const semantic of analysis.elements.filter(
    (e) => e.role === 'connector_arrow' && !e.shape.path
  )) {
    const measured = newElements.find((m) => m.id === semantic.id)
    if (!measured) continue
    const pathOwner = analysis.elements.find(
      (e) =>
        e.id !== semantic.id &&
        e.role === 'connector_arrow' &&
        e.shape.path &&
        intersection(
          newElements.find((m) => m.id === e.id)!.bbox,
          measured.bbox
        ) /
          (measured.bbox.width * measured.bbox.height) >
          0.9
    )
    if (pathOwner) {
      removed.add(semantic.id)
      retired.set(semantic.id, [pathOwner.id])
    }
  }
  section.measurement.elements = newElements.filter((e) => !removed.has(e.id))
  analysis.elements = analysis.elements.filter((e) => !removed.has(e.id))
  const productPaint = raw.elements
      .filter((e) => productRoles.has(e.role))
      .map((e) => e.paint_order),
    oldProductPaint = productPaint.length ? Math.min(...productPaint) : 0
  for (const object of objects) {
    const id = next.id + ':' + object.id
    section.measurement.elements.push({
      id,
      bbox: object.box,
      kind_guess: 'image',
      ocr_text: '',
      confidence: object.edgeMatch,
      est_font_px: null,
      colours: [],
      rotation_deg: object.rotation,
      corner_radius: 0,
      border: null,
      subject_coverage: object.coverage,
      subject_centre: object.centre,
      words: [],
      measured: true,
      provenance: 'foreground-component',
      shape_id: null,
      member_ids: [id]
    })
    analysis.elements.push({
      id,
      role: 'product_cutout',
      group_id: null,
      paint_order: oldProductPaint + object.paintOrder / 101,
      shape: { ...bareShape, fill: 'image' },
      text: null,
      image_slot: {
        role: 'product_cutout',
        aspect_ratio: object.box.width / object.box.height,
        crop_type: 'cutout',
        subject_coverage: object.coverage,
        edge_clipped: false,
        backdrop_colour: null,
        props: 'none',
        light_direction: 'Reference product lighting',
        camera_angle: object.label,
        painted_text_or_graphics: 'Packaging belongs to the physical product'
      },
      overlaps: [],
      rotation_deg: object.rotation,
      connector: null
    })
  }
  const measurementPath = (id: string) =>
    section.measurement.shapes.find((s) => s.id === id)?.path
  const preparedSemantic = (
    raw: MeasuredReferenceAnalysis['elements'][number],
    m: DetectedCloneElement
  ) => {
    const e = structuredClone(raw)
    if (
      (e.role === 'connector_arrow' || e.role === 'icon_ui') &&
      m.shape_id &&
      measurementPath(m.shape_id)
    ) {
      e.text = null
      e.image_slot = null
      e.shape = {
        ...bareShape,
        corner_style: 'custom_path',
        fill: 'solid',
        path: m.shape_id
      }
      if (e.connector) e.connector.path = m.shape_id
    }
    return e
  }
  for (const measured of section.measurement.elements) {
    const known = analysis.elements.find((e) => e.id === measured.id)
    if (!known && measured.split_from) {
      const patch =
        patches.find((e) => e.id === measured.id) ??
        inheritedCloneFragment(measured, raw)
      if (!patch)
        throw Error('clone_refined_element_needs_semantic_label:' + measured.id)
      analysis.elements.push(preparedSemantic(patch, measured))
      continue
    }
    if (
      known?.role === 'connector_arrow' &&
      measured.shape_id &&
      measurementPath(measured.shape_id)
    ) {
      known.text = null
      known.image_slot = null
      known.shape = {
        ...bareShape,
        corner_style: 'custom_path',
        fill: 'solid',
        path: measured.shape_id
      }
      if (known.connector) known.connector.path = measured.shape_id
    }
    if (known && (!measured.words.length || known.text)) continue
    const candidates = raw.missed
      .filter(
        (m) =>
          measured.recovery_of === m.temp_id ||
          (m.bbox.height <= 3 &&
            measured.bbox.height <= 4 &&
            Math.abs(m.bbox.y - measured.bbox.y) <= 16 &&
            Math.abs(m.bbox.x - measured.bbox.x) <= 16) ||
          (['badge', 'price_pill'].includes(m.role) &&
            distance(m.bbox, measured.bbox) < 30 &&
            measured.bbox.width >= m.bbox.width * 0.6 &&
            measured.bbox.width <= m.bbox.width * 1.5 &&
            measured.bbox.height >= m.bbox.height * 0.5 &&
            measured.bbox.height <= m.bbox.height * 1.7) ||
          measured.id ===
            next.id + ':recover:' + m.temp_id.replace(/[^a-zA-Z0-9_-]/g, '_') ||
          boxIou(m.bbox, measured.bbox) > 0.55 ||
          (intersection(m.bbox, measured.bbox) /
            (measured.bbox.width * measured.bbox.height) >
            0.5 &&
            distance(m.bbox, measured.bbox) < 24)
      )
      .sort(
        (a, b) =>
          distance(a.bbox, measured.bbox) - distance(b.bbox, measured.bbox)
      )
    const miss = candidates[0]
    if (!miss) {
      if (!known)
        throw Error('clone_refined_element_needs_semantic_label:' + measured.id)
      continue
    }
    const patch = patches.find((e) => e.id === measured.id)
    if (patch) {
      if (patch.role !== miss.role)
        throw Error('clone_refined_label_role_changed')
      analysis.elements.push(preparedSemantic(patch, measured))
      resolvedMisses.add(miss.temp_id)
      continue
    }
    const anchors = [...raw.elements, ...patches]
      .filter((e) => e.role === miss.role && e.text)
      .map((e) => ({
        semantic: e,
        measured:
          section.measurement.elements.find((m) => m.id === e.id) ??
          old.measurement.elements.find((m) => m.id === e.id)!
      }))
      .sort(
        (a, b) =>
          distance(a.measured.bbox, measured.bbox) -
          distance(b.measured.bbox, measured.bbox)
      )
    const anchor = anchors[0],
      text = measured.words.length
        ? (() => {
            if (!anchor)
              throw Error('clone_refined_text_style_unknown:' + measured.id)
            return {
              ...anchor.semantic.text!,
              line_count: 1,
              runs: [
                {
                  ...anchor.semantic.text!.runs[0],
                  text: measured.words.map((w) => w.text).join(' '),
                  word_ids: measured.words.map((w) => w.id),
                  colour: measured.words[0].ink_colour
                }
              ]
            }
          })()
        : null
    const adjacent =
      anchor &&
      distance(anchor.measured.bbox, measured.bbox) <
        Math.max(80, anchor.measured.bbox.width + measured.bbox.width) * 0.6 &&
      Math.abs(anchor.measured.bbox.x - measured.bbox.x) < 30
    const semantic = {
      id: measured.id,
      role: miss.role,
      group_id: text
        ? adjacent
          ? anchor.semantic.group_id
          : null
        : next.id + ':miss:' + miss.temp_id,
      paint_order: known?.paint_order ?? anchor?.semantic.paint_order ?? 10,
      shape: {
        ...bareShape,
        path: measured.shape_id,
        fill: measured.shape_id ? ('solid' as const) : ('none' as const)
      },
      text,
      image_slot: null,
      overlaps: [],
      rotation_deg: measured.rotation_deg,
      connector: null
    }
    resolvedMisses.add(miss.temp_id)
    if (known) analysis.elements[analysis.elements.indexOf(known)] = semantic
    else analysis.elements.push(semantic)
  }
  // An existing sampled gradient can also paint its measured outer contour; no model supplies stops or angle.
  for (const semantic of analysis.elements.filter(
    (e) => e.role === 'gradient_band' && !e.shape.gradient
  )) {
    const measured = section.measurement.elements.find(
        (e) => e.id === semantic.id
      )!,
      gradient = section.measurement.shapes.find(
        (s) => s.gradient && boxIou(s.bbox, measured.bbox) > 0.9
      )
    if (gradient) {
      semantic.shape.gradient = gradient.id
      semantic.shape.fill = 'gradient'
      const path = section.measurement.shapes.find(
        (s) => s.id === semantic.shape.path
      )
      if (path) path.gradient = gradient.gradient
    }
  }
  const ids = new Set(analysis.elements.map((e) => e.id))
  const resolve = (id: string, from: string) => {
    if (ids.has(id)) return id
    const replacements = retired.get(id)?.filter((id) => ids.has(id)) ?? []
    const box = section.measurement.elements.find((e) => e.id === from)!.bbox
    return (
      replacements.sort(
        (a, b) =>
          distance(
            section.measurement.elements.find((e) => e.id === a)!.bbox,
            box
          ) -
          distance(
            section.measurement.elements.find((e) => e.id === b)!.bbox,
            box
          )
      )[0] ?? null
    )
  }
  for (const e of analysis.elements) {
    e.overlaps = e.overlaps.flatMap((o) => {
      const id = resolve(o.id, e.id)
      return id ? [{ ...o, id }] : []
    })
    if (e.connector) {
      const from = resolve(e.connector.from_id, e.id),
        to = resolve(e.connector.to_id, e.id)
      if (!from || !to) throw Error('clone_refined_connector_owner_unknown')
      e.connector = { ...e.connector, from_id: from, to_id: to }
    }
  }
  section.measurement.warnings = section.measurement.warnings.filter((w) => {
    if (!w.startsWith('Low OCR confidence: ')) return true
    const id = w.slice(20)
    return (
      !removed.has(id) &&
      !old.measurement.elements.some(
        (e) => removed.has(e.id) && e.member_ids?.includes(id)
      )
    )
  })
  analysis.missed = analysis.missed.filter(
    (m) => !resolvedMisses.has(m.temp_id)
  )
  analysis.scene_briefs = analysis.scene_briefs.filter((b) =>
    ids.has(b.element_id)
  )
  analysis.unsupported = analysis.unsupported.filter((u) =>
    ids.has(u.element_id)
  )
  analysis.elements
    .sort((a, b) => a.paint_order - b.paint_order)
    .forEach((e, i) => {
      e.paint_order = i
    })
  const expected = section.measurement.elements.map((e) => e.id),
    actual = analysis.elements.map((e) => e.id),
    missing = expected.filter((id) => !actual.includes(id)),
    extra = actual.filter((id) => !expected.includes(id)),
    duplicate = actual.filter((id, i) => actual.indexOf(id) !== i)
  if (missing.length || extra.length || duplicate.length)
    throw Error(
      'clone_rebind_coverage:missing:' +
        missing.join('_') +
        ':extra:' +
        extra.join('_') +
        ':duplicate:' +
        duplicate.join('_')
    )
  const bound = bindMeasuredAnalysis(analysis, section)
  return {
    section,
    analysis: bound.analysis,
    status: bound.status,
    reasons: bound.reasons,
    resolvedMisses: [...resolvedMisses],
    replaced: [...retired].map(([id, owners]) => ({ id, owners }))
  }
}
