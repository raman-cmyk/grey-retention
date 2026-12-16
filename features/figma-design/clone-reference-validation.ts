import { measuredReferenceAnalysisSchema } from './clone-reference-analysis-schema'
import type { MeasuredReferenceSection } from './clone-measure-reference'
const sameBox = (
  a: MeasuredReferenceSection['box'],
  b: MeasuredReferenceSection['box']
) =>
  ['x', 'y', 'width', 'height'].every(
    (k) => a[k as keyof typeof a] === b[k as keyof typeof b]
  )
/** Semantic labels come from vision; redundant geometry and OCR strings are always rebound to code evidence. */
export function bindMeasuredAnalysis(
  raw: unknown,
  section: MeasuredReferenceSection,
  scopeIds?: string[]
) {
  const analysis = measuredReferenceAnalysisSchema.parse(raw)
  for (const e of analysis.elements) {
    const source = section.measurement.elements.find((s) => s.id === e.id)
    if (!source) throw Error('clone_analyst_element_coverage')
    e.rotation_deg = source.rotation_deg
    if (e.image_slot) {
      e.image_slot.aspect_ratio = source.bbox.width / source.bbox.height
      e.image_slot.subject_coverage = source.subject_coverage
    }
    for (const run of e.text?.runs ?? []) {
      if (run.word_ids.some((id) => !source.words.some((w) => w.id === id)))
        throw Error('clone_analyst_unmeasured_text_run')
      run.text = run.word_ids
        .map((id) => source.words.find((w) => w.id === id)!.text)
        .join(' ')
    }
  }
  for (const brief of analysis.scene_briefs)
    for (const slot of brief.product_slots) {
      const source = section.measurement.elements.find(
        (s) => s.id === slot.element_id
      )
      if (!source) throw Error('clone_analyst_invented_product_box')
      slot.bbox = source.bbox
      slot.rotation_deg = source.rotation_deg
    }
  return validateMeasuredAnalysis(analysis, section, scopeIds)
}
/** Models label measurements; they cannot certify a made-up path, box, run or rotation. */
export function validateMeasuredAnalysis(
  raw: unknown,
  section: MeasuredReferenceSection,
  scopeIds?: string[]
) {
  const analysis = measuredReferenceAnalysisSchema.parse(raw),
    measurement = section.measurement
  if (analysis.section_index !== section.index)
    throw Error('clone_analyst_wrong_section')
  const ids = new Set(measurement.elements.map((e) => e.id)),
    expectedIds = scopeIds ? new Set(scopeIds) : ids
  if ([...expectedIds].some((id) => !ids.has(id)))
    throw Error('clone_analysis_unknown_scope')
  if (
    analysis.elements.length !== expectedIds.size ||
    new Set(analysis.elements.map((e) => e.id)).size !== expectedIds.size ||
    analysis.elements.some((e) => !expectedIds.has(e.id))
  )
    throw Error('clone_analyst_element_coverage')
  const path = (id: string | null, gradient = false) => {
    if (id !== null) {
      const shape = measurement.shapes.find((s) => s.id === id)
      if (!shape || (gradient ? !shape.gradient : !shape.path))
        throw Error('clone_analyst_unknown_shape')
    }
  }
  path(analysis.background.gradient, true)
  path(analysis.edges.top.path)
  path(analysis.edges.bottom.path)
  for (const element of analysis.elements) {
    const source = measurement.elements.find((e) => e.id === element.id)!
    if (element.rotation_deg !== source.rotation_deg)
      throw Error('clone_analyst_changed_rotation')
    path(element.shape.path)
    path(element.shape.gradient, true)
    if (element.overlaps.some((o) => !ids.has(o.id)))
      throw Error('clone_analyst_unknown_overlap')
    if (element.connector) {
      path(element.connector.path)
      if (
        !ids.has(element.connector.from_id) ||
        !ids.has(element.connector.to_id)
      )
        throw Error('clone_analyst_unknown_connector')
    }
    if (element.text) {
      const expected = source.words.map((w) => w.id),
        actual = element.text.runs.flatMap((r) => r.word_ids)
      if (
        !expected.length ||
        actual.length !== expected.length ||
        new Set(actual).size !== expected.length ||
        expected.some((id) => !actual.includes(id))
      )
        throw Error('clone_analyst_unmeasured_text_run')
      for (const run of element.text.runs) {
        const expected = run.word_ids
          .map((id) => source.words.find((w) => w.id === id)!.text)
          .join(' ')
          .normalize('NFKC')
          .replace(/\s+/g, ' ')
          .trim()
        if (run.text.normalize('NFKC').replace(/\s+/g, ' ').trim() !== expected)
          throw Error('clone_analyst_rewrote_source_text')
      }
    } else if (source.kind_guess === 'text')
      throw Error('clone_analyst_missing_text_runs')
    if (element.image_slot) {
      if (
        Math.abs(
          element.image_slot.aspect_ratio -
            source.bbox.width / source.bbox.height
        ) > 0.001 ||
        element.image_slot.subject_coverage !== source.subject_coverage
      )
        throw Error('clone_analyst_changed_image_measurement')
    }
    if (
      ['scene_artwork', 'styled_product_tile'].includes(element.role) &&
      analysis.scene_briefs.filter((b) => b.element_id === element.id)
        .length !== 1
    )
      throw Error('clone_analyst_missing_scene_brief')
  }
  for (const brief of analysis.scene_briefs) {
    if (!ids.has(brief.element_id)) throw Error('clone_analyst_unknown_scene')
    for (const slot of brief.product_slots) {
      const source = measurement.elements.find((e) => e.id === slot.element_id)
      if (
        !source ||
        !sameBox(slot.bbox, source.bbox) ||
        slot.rotation_deg !== source.rotation_deg
      )
        throw Error('clone_analyst_invented_product_box')
    }
  }
  const blockingWarnings = measurement.warnings.filter((warning) => {
    const prefix = 'Low OCR confidence: '
    if (!warning.startsWith(prefix)) return true
    const id = warning.slice(prefix.length),
      source = measurement.elements.find(
        (e) => e.id === id || e.member_ids?.includes(id)
      )
    if (!source) return true
    if (source.text_geometry_verified) return false
    if (
      source.shape_id &&
      analysis.elements.some(
        (e) =>
          e.id === source.id &&
          e.role === 'connector_arrow' &&
          e.shape.path === source.shape_id
      )
    )
      return false
    if (scopeIds && !expectedIds.has(source.id)) return false
    // OCR inside a code-detected photo is packaging, not independently rewritten email copy.
    if (source.kind_guess === 'image' && source.member_ids?.includes(id))
      return false
    const semantic = analysis.elements.find((e) => e.id === source.id)
    if (!semantic) return true
    const related = analysis.elements.filter(
      (e) =>
        (semantic.role === 'watermark_text' && e.role === 'watermark_text') ||
        e.id === semantic.id ||
        (semantic.group_id && e.group_id === semantic.group_id)
    )
    const bounds = related.flatMap((e) => {
      const measured = measurement.elements.find((m) => m.id === e.id)!
      if (
        ([
          'product_cutout',
          'styled_product_tile',
          'lifestyle_photo',
          'scene_artwork',
          'logo'
        ].includes(e.role) &&
          measured.kind_guess === 'image') ||
        (semantic.role === 'watermark_text' &&
          e.role === 'watermark_text' &&
          e.shape.path)
      )
        return [measured.bbox]
      return []
    })
    const covered =
      source.words.length &&
      source.words.every((word) =>
        bounds.some(
          (b) =>
            word.box.x >= b.x - 1 &&
            word.box.y >= b.y - 1 &&
            word.box.x + word.box.width <= b.x + b.width + 1 &&
            word.box.y + word.box.height <= b.y + b.height + 1
        )
      )
    return !covered
  })
  const resolvedMisses = analysis.missed.flatMap((m) => {
    const known = measurement.elements.find((e) => {
      const a = m.bbox,
        b = e.bbox,
        intersection =
          Math.max(
            0,
            Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)
          ) *
          Math.max(
            0,
            Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y)
          )
      return (
        intersection /
          (a.width * a.height + b.width * b.height - intersection) >=
          0.65 &&
        (e.words.length > 0 ||
          !!measurement.shapes.find((s) => s.id === e.shape_id && s.path))
      )
    })
    return known ? [{ temp_id: m.temp_id, elementId: known.id }] : []
  })
  const reasons = [
    ...blockingWarnings,
    ...analysis.missed
      .filter((m) => !resolvedMisses.some((r) => r.temp_id === m.temp_id))
      .map((m) => 'Unmeasured ' + m.temp_id + ': ' + m.why_missed),
    ...analysis.unsupported
      .filter((u) => {
        const e = analysis.elements.find((e) => e.id === u.element_id),
          measured = measurement.elements.find((e) => e.id === u.element_id)
        return (
          !(
            e?.role === 'compare_at_price' &&
            /strikethrough|strike.through/i.test(u.effect)
          ) &&
          !(
            e?.role === 'price_pill' &&
            /rotated.*oval.*pill/i.test(u.effect) &&
            e.shape.path
          ) &&
          !(
            e?.role === 'price' &&
            /superscript cents/i.test(u.effect) &&
            measured?.price_parts
          )
        )
      })
      .map((u) => 'Unsupported ' + u.element_id + ': ' + u.effect)
  ]
  for (const edge of [analysis.edges.top, analysis.edges.bottom])
    if (edge.type !== 'straight' && !edge.path)
      reasons.push('A non-straight edge has no measured path')
  for (const element of analysis.elements) {
    if (element.role === 'gradient_band' && !element.shape.gradient)
      reasons.push('Unmeasured gradient: ' + element.id)
    if (
      element.role === 'connector_arrow' &&
      !element.connector &&
      !element.shape.path
    )
      reasons.push('Unmeasured connector: ' + element.id)
  }
  for (const missed of analysis.missed)
    if (
      missed.bbox.x < 0 ||
      missed.bbox.y < 0 ||
      missed.bbox.x + missed.bbox.width > measurement.width ||
      missed.bbox.y + missed.bbox.height > measurement.height
    )
      throw Error('clone_analyst_missed_outside_section')
  if (analysis.unsupported.some((u) => !ids.has(u.element_id)))
    throw Error('clone_analyst_unknown_unsupported')
  if (analysis.confidence < 0.7)
    reasons.push('Reference Analyst confidence is below 0.7')
  for (const element of analysis.elements)
    if (
      [
        'headline',
        'subheadline',
        'body',
        'price',
        'compare_at_price',
        'watermark_text',
        'nav_link',
        'footer_text',
        'cta_text_link'
      ].includes(element.role) &&
      !element.text &&
      !(element.role === 'watermark_text' && element.shape.path)
    )
      reasons.push('Unmeasured text runs: ' + element.id)
  const groups = [
    ...new Set(
      analysis.elements.flatMap((e) => (e.group_id ? [e.group_id] : []))
    )
  ].map((group_id) => {
    const members = analysis.elements
      .filter((e) => e.group_id === group_id)
      .map((e) => measurement.elements.find((m) => m.id === e.id)!)
    const x = Math.min(...members.map((m) => m.bbox.x)),
      y = Math.min(...members.map((m) => m.bbox.y))
    return {
      group_id,
      element_ids: members.map((m) => m.id),
      bbox: {
        x,
        y,
        width: Math.max(...members.map((m) => m.bbox.x + m.bbox.width)) - x,
        height: Math.max(...members.map((m) => m.bbox.y + m.bbox.height)) - y
      }
    }
  })
  return {
    analysis,
    diagnostics: measurement.warnings,
    resolvedMisses,
    groups,
    resolved_shapes: measurement.shapes.filter(
      (shape) =>
        analysis.background.gradient === shape.id ||
        analysis.edges.top.path === shape.id ||
        analysis.edges.bottom.path === shape.id ||
        analysis.elements.some(
          (e) =>
            e.shape.path === shape.id ||
            e.shape.gradient === shape.id ||
            e.connector?.path === shape.id
        )
    ),
    status: reasons.length
      ? ('needs-remeasurement' as const)
      : ('analysed' as const),
    reasons,
    geometry: measurement.elements.map((e) => ({
      id: e.id,
      bbox: e.bbox,
      rotation_deg: e.rotation_deg
    })),
    coverageCertified: false as const
  }
}
