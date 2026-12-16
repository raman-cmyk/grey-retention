import { z } from 'zod'
import { imageDigest } from './clone-quality'
import type { CanonicalCloneElement } from './clone-canonical'
import type { MeasuredMapping } from './clone-plan-schema'
import type { MeasuredReferenceSection } from './clone-measure-reference'
import {
  nativeTextSpecSchema,
  type NativeTextSpec,
  type NativeInkFit
} from './clone-native-text'
import { cloneImageRoles } from './clone-plan-checks'
export type CloneFontProbe = {
  sectionIndex: number
  elementId: string
  runIndex: number
  sourceWordId: string
  sourceInkHeight: number
  spec: NativeTextSpec
}
export const calibratedCloneFontSchema = z.strictObject({
  sectionIndex: z.int().nonnegative(),
  elementId: z.string(),
  runIndex: z.int().nonnegative(),
  size: z.number().min(4).max(200),
  sourceWordId: z.string(),
  sourceInkHeight: z.number().positive(),
  probeScreenshotDigest: z.string().regex(/^[a-f0-9]{64}$/)
})
/** Calibrate on reference words before brand copy exists, so a long draft can never drive font shrinking. */
export function cloneFontProbes(
  elements: CanonicalCloneElement[],
  mapping: MeasuredMapping,
  sections: MeasuredReferenceSection[]
): CloneFontProbe[] {
  return elements
    .filter(
      (e) =>
        e.text &&
        !cloneImageRoles.has(e.role) &&
        mapping.sections.some(
          (s) => s.reference_index === e.sectionIndex && s.kept
        )
    )
    .flatMap((e) =>
      e.text!.runs.map((run, i) => {
        const font = mapping.font_map.find(
            (f) =>
              f.section_index === e.sectionIndex &&
              f.element_id === e.id &&
              f.run_index === i
          ),
          section = sections.find((s) => s.index === e.sectionIndex)!
        if (!font) throw Error('clone_probe_font_unmapped')
        const words = section.measurement.elements
            .flatMap((m) => m.words)
            .filter(
              (w) =>
                run.word_ids.includes(w.id) &&
                /[\p{L}\p{N}]/u.test(w.text) &&
                w.text.length <= 30
            )
            .sort(
              (a, b) =>
                b.confidence - a.confidence || b.box.height - a.box.height
            ),
          word = words[0]
        if (!word) throw Error('clone_probe_reference_word_missing')
        const id =
          'font-' +
          imageDigest(Buffer.from(e.sectionIndex + ':' + e.id + ':' + i)).slice(
            0,
            32
          )
        return {
          sectionIndex: e.sectionIndex,
          elementId: e.id,
          runIndex: i,
          sourceWordId: word.id,
          sourceInkHeight: word.cap_height_px,
          spec: nativeTextSpecSchema.parse({
            id,
            sectionIndex: e.sectionIndex,
            box: { x: 0, y: 0, width: 2000, height: 200 },
            text: word.text,
            align: 'left',
            referenceLines: 1,
            role: 'font_calibration',
            runs: [
              {
                text: word.text,
                font: {
                  family: font.brand_font,
                  weight: font.weight,
                  italic: font.italic,
                  size: 100,
                  lineHeight: 140,
                  letterSpacing: 0
                },
                colour: '#000000'
              }
            ]
          })
        }
      })
    )
}
export function calibratedCloneFonts(
  probes: CloneFontProbe[],
  receipts: NativeInkFit[]
) {
  if (receipts.length !== probes.length)
    throw Error('clone_font_probe_coverage')
  return probes.map((p) => {
    const list = receipts.filter(
        (r) => r.id === p.spec.id && r.sectionIndex === p.sectionIndex
      ),
      r = list[0]
    if (
      list.length !== 1 ||
      r.textDigest !== imageDigest(Buffer.from(p.spec.text)) ||
      r.fontDigest !==
        imageDigest(
          Buffer.from(JSON.stringify(p.spec.runs.map((r) => r.font)))
        ) ||
      r.lineCount !== 1 ||
      r.ink.height <= 0
    )
      throw Error('clone_font_probe_receipt_mismatch')
    const size =
      Math.round(((100 * p.sourceInkHeight) / r.ink.height) * 100) / 100
    if (size < 4 || size > 200)
      throw Error('clone_calibrated_font_out_of_bounds')
    return {
      sectionIndex: p.sectionIndex,
      elementId: p.elementId,
      runIndex: p.runIndex,
      size,
      sourceWordId: p.sourceWordId,
      sourceInkHeight: p.sourceInkHeight,
      probeScreenshotDigest: r.screenshotDigest
    }
  })
}
export type CalibratedCloneFont = ReturnType<
  typeof calibratedCloneFonts
>[number]
