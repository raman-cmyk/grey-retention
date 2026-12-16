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
    return [
      nativeTextSpecSchema.parse({
        id: e.id,
        sectionIndex: e.sectionIndex,
        box: e.box,
        text,
        align: e.text.align,
        referenceLines,
        role: e.role,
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
                  (m.section_index === e.sectionIndex ||
                    m.section_index === null)
              )?.brand_hex ??
            (() => {
              throw Error('clone_copy_unmapped_colour')
            })()
        }))
      })
    ]
  })
}
