import { it, expect, vi } from 'vitest'
vi.mock('./clone-reference-validation', () => ({
  validateMeasuredAnalysis: (analysis: unknown) => ({ analysis })
}))
import { canonicalCloneElements } from './clone-canonical'
import type { MeasuredReferenceSection } from './clone-measure-reference'
import type { MeasuredReferenceAnalysis } from './clone-reference-analysis-schema'
it('separates distant physical social icons while retaining overlapping pieces of each icon', () => {
  const boxes = [
      { x: 10, y: 10, width: 15, height: 30 },
      { x: 100, y: 10, width: 30, height: 30 },
      { x: 98, y: 8, width: 34, height: 34 },
      { x: 200, y: 10, width: 25, height: 30 },
      { x: 300, y: 15, width: 30, height: 20 },
      { x: 298, y: 13, width: 34, height: 24 }
    ],
    measured = boxes.map((bbox, i) => ({
      id: 'e' + i,
      bbox,
      words: [],
      colours: ['#222222'],
      confidence: 1
    })),
    semantic = measured.map((e, i) => ({
      id: e.id,
      group_id: 'social-row',
      role: 'icon_social',
      rotation_deg: 0,
      paint_order: i,
      shape: {
        fill: 'none',
        corner_style: 'square',
        path: null,
        gradient: null
      },
      text:
        i === 0
          ? {
              case: 'lower',
              align: 'center',
              line_count: 1,
              live: false,
              runs: []
            }
          : null
    })),
    output = canonicalCloneElements(
      {
        id: 'footer',
        index: 1,
        measurement: { elements: measured }
      } as unknown as MeasuredReferenceSection,
      { elements: semantic } as unknown as MeasuredReferenceAnalysis
    )
  expect(output).toHaveLength(4)
  expect(output.map((e) => e.memberIds.length)).toEqual([1, 2, 1, 2])
  expect(output.every((e) => e.text === null && e.box.width <= 34)).toBe(true)
  expect(output.flatMap((e) => e.memberIds).toSorted()).toEqual(
    measured.map((e) => e.id).toSorted()
  )
})
