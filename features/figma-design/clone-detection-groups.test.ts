// @vitest-environment node
import { describe, it, expect } from 'vitest'
import { groupMeasuredComponents } from './clone-detection-groups'
import type { DetectedCloneElement } from './clone-detection'
const element = (
  id: string,
  x: number,
  kind: 'shape' | 'image' | 'text' = 'shape'
): DetectedCloneElement => ({
  id,
  bbox: { x, y: 10, width: 20, height: 30 },
  kind_guess: kind,
  ocr_text: '',
  confidence: 0.8,
  est_font_px: null,
  colours: ['#aaaacc'],
  rotation_deg: 0,
  corner_radius: 0,
  border: null,
  subject_coverage: null,
  subject_centre: null,
  words: [],
  measured: true,
  provenance: kind === 'image' ? 'foreground-component' : 'colour-region',
  shape_id: null
})
describe('lossless analysis grouping', () => {
  it('groups neighboring same-colour parts with a code-computed union box', () => {
    const raw = [element('s1:shape:1', 10), element('s1:shape:2', 35)]
    const r = groupMeasuredComponents(raw, [], 600)
    expect(r.elements).toHaveLength(1)
    expect(r.elements[0].bbox).toEqual({ x: 10, y: 10, width: 45, height: 30 })
    expect(r.elements[0].member_ids).toEqual(raw.map((e) => e.id))
  })
  it('does not swallow OCR or full-width ribbons into photo parts', () => {
    const photo = {
        ...element('photo', 0, 'image'),
        bbox: { x: 0, y: 0, width: 600, height: 200 }
      },
      text = element('text', 40, 'text'),
      ribbon = {
        ...element('band', 0),
        bbox: { x: 0, y: 50, width: 600, height: 40 }
      },
      detail = element('detail', 60)
    const r = groupMeasuredComponents([photo, text, ribbon, detail], [], 600)
    expect(r.elements.map((e) => e.id)).toEqual(
      expect.arrayContaining(['photo', 'text', 'band'])
    )
    expect(r.elements.find((e) => e.id === 'photo')?.member_ids).toContain(
      'detail'
    )
    expect(r.elements.flatMap((e) => e.member_ids!)).toHaveLength(4)
  })
})
