import type { CanonicalCloneElement } from './clone-canonical'
import type { MeasuredCopy, MeasuredMapping } from './clone-plan-schema'
import { nativeTextSpecSchema, type NativeTextSpec } from './clone-native-text'
import { cloneImageRoles } from './clone-plan-checks'
import type { CalibratedCloneFont } from './clone-font-calibration'
export function nativeCloneTextSpecs(
  elements: CanonicalCloneElement[],
  mapping: MeasuredMapping,
  copy: MeasuredCopy,
  calibrated: CalibratedCloneFont[]
): NativeTextSpec[] {
  return copy.copy.flatMap((c) => {
    const e = elements.find(
      (e) => e.sectionIndex === c.section_index && e.id === c.element_id
    )
    if (!e || !e.text || cloneImageRoles.has(e.role))
      throw Error('clone_copy_unmeasured_text')
    if (!e.fontSize) throw Error('clone_copy_unmeasured_font_size')
    const maps = c.runs.map((_, i) =>
      mapping.font_map.find(
        (f) =>
          f.section_index === c.section_index &&
          f.element_id === c.element_id &&
          f.run_index === i
      )
    )
    if (maps.some((f) => !f)) throw Error('clone_copy_unmapped_font')
    const text = c.lines.join('\n')
    if (
      text.replace(/\s/g, '') !==
      c.runs
        .map((r) => r.text)
        .join('')
        .replace(/\s/g, '')
    )
      throw Error('clone_copy_run_text_mismatch')
    const referenceLines = e.text.line_count
    const spec = nativeTextSpecSchema.parse({
      id: e.id,
      sectionIndex: e.sectionIndex,
      box: e.box,
      text,
      align: e.text.align,
      referenceLines,
      role: e.role,
      ...(e.textDecoration ? { textDecoration: e.textDecoration } : {}),
      runs: c.runs.map((r, i) => ({
        text: r.text,
        font: {
          family: maps[i]!.brand_font,
          weight: maps[i]!.weight,
          italic: maps[i]!.italic,
          size:
            calibrated.find(
              (f) =>
                f.sectionIndex === e.sectionIndex &&
                f.elementId === e.id &&
                f.runIndex === i
            )?.size ??
            (() => {
              throw Error('clone_copy_requires_native_font_calibration')
            })(),
          lineHeight: Math.max(1, e.box.height / referenceLines),
          letterSpacing: maps[i]!.letter_spacing
        },
        colour:
          mapping.colour_map
            .toSorted(
              (a, b) =>
                Number(b.section_index !== null) -
                Number(a.section_index !== null)
            )
            .find(
              (m) =>
                m.reference_hex.toLowerCase() ===
                  e.text!.runs[i].colour.toLowerCase() &&
                (m.section_index === e.sectionIndex || m.section_index === null)
            )?.brand_hex ??
          (() => {
            throw Error('clone_copy_unmapped_colour')
          })()
      }))
    })
    if (!e.priceParts) return [spec]
    if (spec.runs.length !== 1)
      throw Error('clone_price_requires_single_measured_style')
    const match = spec.text.match(/^([^0-9]*)([0-9]+)(?:[.,]([0-9]{2}))?$/u)
    if (!match) throw Error('clone_price_requires_literal_catalog_amount')
    return (['main', 'cents'] as const).map((part) => {
      const box = e.priceParts![part],
        text = part === 'main' ? match[1] + match[2] : '.' + (match[3] ?? '00'),
        ratio = part === 'main' ? 1 : box.height / e.priceParts!.main.height
      return nativeTextSpecSchema.parse({
        ...spec,
        id: e.id + ':' + part,
        ownerId: e.id,
        box,
        text,
        align: 'left',
        referenceLines: 1,
        runs: [
          {
            ...spec.runs[0],
            text,
            font: {
              ...spec.runs[0].font,
              size: spec.runs[0].font.size * ratio,
              lineHeight: box.height
            }
          }
        ]
      })
    })
  })
}
