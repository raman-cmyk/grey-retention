import { createHash } from 'node:crypto'
import type { DetectedCloneElement, TracedCloneShape } from './clone-detection'
const overlap = (
  a: DetectedCloneElement['bbox'],
  b: DetectedCloneElement['bbox']
) =>
  Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) *
  Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y))
const rgb = (hex: string) =>
  [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
const similar = (a: DetectedCloneElement, b: DetectedCloneElement) =>
  a.colours[0] &&
  b.colours[0] &&
  Math.hypot(...rgb(a.colours[0]).map((n, i) => n - rgb(b.colours[0])[i])) < 28
/** Preserve every raw component, while avoiding a model response for each highlight inside a photo. */
export function groupMeasuredComponents(
  raw: DetectedCloneElement[],
  shapes: TracedCloneShape[],
  width: number
) {
  const assigned = new Set<string>(),
    elements: DetectedCloneElement[] = [],
    extraShapes: TracedCloneShape[] = []
  for (const photo of raw
    .filter((e) => e.kind_guess === 'image')
    .sort(
      (a, b) => b.bbox.width * b.bbox.height - a.bbox.width * a.bbox.height
    )) {
    if (assigned.has(photo.id)) continue
    const members = raw.filter(
      (e) =>
        !assigned.has(e.id) &&
        e.kind_guess !== 'text' &&
        (e.id === photo.id ||
          (overlap(e.bbox, photo.bbox) / (e.bbox.width * e.bbox.height) >
            0.95 &&
            e.bbox.width < width * 0.6 &&
            !e.id.includes(':stroke:')))
    )
    for (const member of members) assigned.add(member.id)
    elements.push({ ...photo, member_ids: members.map((e) => e.id) })
  }
  for (const seed of raw) {
    if (assigned.has(seed.id)) continue
    if (
      seed.kind_guess === 'text' ||
      seed.bbox.width > width * 0.5 ||
      seed.id.includes(':stroke:') ||
      seed.provenance !== 'colour-region'
    ) {
      elements.push({ ...seed, member_ids: [seed.id] })
      assigned.add(seed.id)
      continue
    }
    const members = [seed]
    assigned.add(seed.id)
    for (let grew = true; grew;) {
      grew = false
      for (const candidate of raw) {
        if (
          assigned.has(candidate.id) ||
          candidate.kind_guess === 'text' ||
          candidate.bbox.width > width * 0.5 ||
          candidate.provenance !== 'colour-region' ||
          candidate.id.includes(':stroke:') ||
          !similar(seed, candidate)
        )
          continue
        if (
          members.some((e) => {
            const a = e.bbox,
              b = candidate.bbox,
              h = Math.max(a.height, b.height),
              gap = Math.max(
                0,
                Math.max(a.x, b.x) - Math.min(a.x + a.width, b.x + b.width)
              )
            return (
              Math.abs(a.y + a.height / 2 - b.y - b.height / 2) < h * 0.3 &&
              gap < h * 0.7 &&
              Math.min(a.height, b.height) > h * 0.4
            )
          })
        ) {
          members.push(candidate)
          assigned.add(candidate.id)
          grew = true
        }
      }
    }
    if (members.length === 1) {
      elements.push({ ...seed, member_ids: [seed.id] })
      continue
    }
    const x = Math.min(...members.map((e) => e.bbox.x)),
      y = Math.min(...members.map((e) => e.bbox.y)),
      bbox = {
        x,
        y,
        width: Math.max(...members.map((e) => e.bbox.x + e.bbox.width)) - x,
        height: Math.max(...members.map((e) => e.bbox.y + e.bbox.height)) - y
      }
    const id =
      seed.id.split(':').slice(0, -2).join(':') +
      ':group:' +
      createHash('sha256')
        .update(
          members
            .map((e) => e.id)
            .sort()
            .join('|')
        )
        .digest('hex')
        .slice(0, 10)
    const sourceShapes = members.flatMap((e) =>
        shapes.filter((s) => s.id === e.shape_id)
      ),
      path = sourceShapes.map((s) => s.path ?? '').join(' ')
    if (path && path.length <= 32000)
      extraShapes.push({
        id,
        element_id: id,
        bbox,
        type: 'contour',
        path,
        fill_rule: 'nonzero',
        colour: seed.colours[0] ?? '#000000',
        rotation_deg: null,
        gradient: null,
        max_simplification_error_px: 1,
        pixel_area: sourceShapes.reduce((n, s) => n + s.pixel_area, 0),
        confidence: Math.min(...members.map((e) => e.confidence))
      })
    elements.push({
      ...seed,
      id,
      bbox,
      kind_guess: 'shape',
      shape_id: path && path.length <= 32000 ? id : null,
      rotation_deg: null,
      corner_radius: null,
      member_ids: members.map((e) => e.id)
    })
  }
  const ids = elements.flatMap((e) => e.member_ids ?? [])
  if (ids.length !== raw.length || new Set(ids).size !== raw.length)
    throw Error('clone_component_group_coverage')
  return { elements, shapes: [...shapes, ...extraShapes] }
}
