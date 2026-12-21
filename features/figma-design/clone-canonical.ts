import type { MeasuredReferenceSection } from './clone-measure-reference'
import type { MeasuredReferenceAnalysis } from './clone-reference-analysis-schema'
import type { CloneBox } from './clone-quality'
import { canonicalCloneText } from './clone-canonical-text'
import { validateMeasuredAnalysis } from './clone-reference-validation'
export type CanonicalCloneElement = {
  id: string
  memberIds: string[]
  sectionIndex: number
  box: CloneBox
  role: MeasuredReferenceAnalysis['elements'][number]['role']
  cornerStyle: MeasuredReferenceAnalysis['elements'][number]['shape']['corner_style']
  fill: MeasuredReferenceAnalysis['elements'][number]['shape']['fill']
  paintOrder: number
  rotation: number | null
  text: MeasuredReferenceAnalysis['elements'][number]['text']
  ocrText: string
  fontSize: number | null
  colours: string[]
  shapeIds: string[]
  priceParts?: { main: CloneBox; cents: CloneBox }
  textDecoration?: 'STRIKETHROUGH'
  warnings: string[]
}
const imageRoles = [
  'scene_artwork',
  'styled_product_tile',
  'product_cutout',
  'lifestyle_photo',
  'logo',
  'icon_social',
  'icon_ui'
]
/** Ink tops vary by glyph (capitals, descenders, mixed weights). Cluster overlapping line bands. */
export function measuredLineCount(
  boxes: CloneBox[],
  rotation: number | null = null
) {
  const radians = -((rotation ?? 0) * Math.PI) / 180,
    bands: { centre: number; height: number; count: number }[] = []
  for (const box of boxes.toSorted((a, b) => a.y - b.y || a.x - b.x)) {
    const centre =
        (box.x + box.width / 2) * Math.sin(radians) +
        (box.y + box.height / 2) * Math.cos(radians),
      band = bands.find(
        (b) =>
          Math.abs(b.centre - centre) <= Math.max(b.height, box.height) * 0.55
      )
    if (band) {
      band.centre = (band.centre * band.count + centre) / (band.count + 1)
      band.height = Math.max(band.height, box.height)
      band.count++
    } else bands.push({ centre, height: box.height, count: 1 })
  }
  return bands.length
}
export function canonicalCloneElements(
  section: MeasuredReferenceSection,
  raw: MeasuredReferenceAnalysis
): CanonicalCloneElement[] {
  const validated = validateMeasuredAnalysis(raw, section),
    analysis = validated.analysis,
    groups = new Map<string, typeof analysis.elements>(),
    physicalIcons = new Map<string, string>()
  // A semantic row is a layout relationship, not one physical icon or hyperlink.
  for (const group of new Set(
    analysis.elements
      .filter((e) => e.role === 'icon_social')
      .map((e) => e.group_id ?? e.id)
  )) {
    const icons = analysis.elements.filter(
      (e) => (e.group_id ?? e.id) === group
    )
    if (icons.some((e) => e.role !== 'icon_social')) continue
    const components: (typeof icons)[] = []
    for (const e of icons.toSorted(
      (a, b) =>
        section.measurement.elements.find((m) => m.id === a.id)!.bbox.x -
        section.measurement.elements.find((m) => m.id === b.id)!.bbox.x
    )) {
      const b = section.measurement.elements.find((m) => m.id === e.id)!.bbox,
        touching = components.filter((c) =>
          c.some((other) => {
            const a = section.measurement.elements.find(
                (m) => m.id === other.id
              )!.bbox,
              gap = Math.max(4, Math.min(a.height, b.height) * 0.15)
            return (
              Math.max(a.x - b.x - b.width, b.x - a.x - a.width, 0) <= gap &&
              Math.max(a.y - b.y - b.height, b.y - a.y - a.height, 0) <= gap
            )
          })
        )
      if (!touching.length) components.push([e])
      else {
        touching[0].push(e, ...touching.slice(1).flat())
        for (const c of touching.slice(1))
          components.splice(components.indexOf(c), 1)
      }
    }
    if (components.length > 1)
      components.forEach((c, i) =>
        c.forEach((e) => physicalIcons.set(e.id, group + ':icon:' + i))
      )
  }
  for (const e of analysis.elements) {
    const siblings = e.group_id
        ? analysis.elements.filter((s) => s.group_id === e.group_id)
        : [e],
      isImage = siblings.some((s) => imageRoles.includes(s.role)),
      mixed =
        !isImage &&
        siblings.some((s) => s.text) &&
        siblings.some((s) => !s.text),
      key =
        physicalIcons.get(e.id) ??
        (e.role === 'watermark_text'
          ? section.id + ':measured-watermark'
          : (e.group_id ?? e.id) +
            (mixed ? (e.text ? ':text' : ':shape') : '') +
            (!isImage &&
            e.text &&
            siblings.some((s) => s.text && s.role !== e.role)
              ? ':' + e.role
              : ''))
    groups.set(key, [...(groups.get(key) ?? []), e])
  }
  return [...groups].map(([id, semantic]) => {
    const members = semantic.map((e) =>
        section.measurement.elements.find((m) => m.id === e.id)!
      ),
      x = Math.min(...members.map((e) => e.bbox.x)),
      y = Math.min(...members.map((e) => e.bbox.y)),
      box = {
        x,
        y,
        width: Math.max(...members.map((e) => e.bbox.x + e.bbox.width)) - x,
        height: Math.max(...members.map((e) => e.bbox.y + e.bbox.height)) - y
      },
      primary =
        semantic.find((e) => imageRoles.includes(e.role)) ??
        semantic.find((e) => e.text) ??
        semantic[0],
      textual = semantic
        .filter((e) => e.text)
        .sort((a, b) => {
          const left = members.find((m) => m.id === a.id)!.bbox,
            right = members.find((m) => m.id === b.id)!.bbox
          return left.y - right.y || left.x - right.x
        }),
      physicalText = canonicalCloneText(textual, members, primary.rotation_deg),
      vectorWatermark =
        primary.role === 'watermark_text' && semantic.some((e) => e.shape.path),
      text =
        primary.text &&
        !vectorWatermark &&
        !['icon_social', 'icon_ui'].includes(primary.role)
          ? {
              ...primary.text,
              runs: physicalText.runs,
              line_count:
                measuredLineCount(
                  physicalText.words.map((w) => w.box),
                  primary.rotation_deg
                ) || primary.text.line_count
            }
          : null,
      warnings: string[] = []
    if (semantic.some((e) => e.rotation_deg !== primary.rotation_deg))
      warnings.push('Grouped elements have different physical rotations')
    if (semantic.some((e) => e.role === 'other'))
      warnings.push('Unclassified measured member remains in this group')
    if (members.some((e) => e.confidence < 0.7))
      warnings.push('Low-confidence source measurement')
    if (imageRoles.includes(primary.role)) {
      const image = members.find((m) => m.id === primary.id)!
      if (box.width * box.height > image.bbox.width * image.bbox.height * 1.5)
        warnings.push(
          'Image group includes a substantially larger region than its anchor'
        )
    }
    return {
      id,
      memberIds: members.map((e) => e.id),
      sectionIndex: section.index,
      box,
      role: primary.role,
      cornerStyle: primary.shape.corner_style,
      fill: primary.shape.fill,
      paintOrder: Math.min(...semantic.map((e) => e.paint_order)),
      rotation: primary.rotation_deg,
      text,
      ocrText: physicalText.words.map((w) => w.text).join(' '),
      fontSize: Math.max(0, ...members.map((m) => m.est_font_px ?? 0)) || null,
      colours: [...new Set(members.flatMap((m) => m.colours))],
      shapeIds: [
        ...new Set(
          semantic.flatMap((e) =>
            [e.shape.path, e.shape.gradient, e.connector?.path].filter(
              (id): id is string => !!id
            )
          )
        )
      ],
      ...(primary.role === 'compare_at_price'
        ? { textDecoration: 'STRIKETHROUGH' as const }
        : {}),
      ...(members.find((m) => m.price_parts)?.price_parts
        ? { priceParts: members.find((m) => m.price_parts)!.price_parts }
        : {}),
      warnings
    }
  })
}
