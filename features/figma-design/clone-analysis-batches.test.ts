// @vitest-environment node
import { it, expect } from 'vitest'
import {
  cloneAnalysisScopes,
  mergeCloneAnalyses
} from './clone-analysis-batches'
import type { MeasuredReferenceSection } from './clone-measure-reference'
import type { MeasuredReferenceAnalysis } from './clone-reference-analysis-schema'
const ids = Array.from({ length: 26 }, (_, i) => 'e' + i)
const section = {
  index: 0,
  measurement: {
    width: 600,
    height: 100,
    elements: ids.map((id) => ({
      id,
      bbox: { x: 0, y: 0, width: 10, height: 10 },
      rotation_deg: 0,
      words: []
    })),
    shapes: [],
    warnings: []
  }
} as unknown as MeasuredReferenceSection
const edge = {
  type: 'straight',
  path: null,
  colour_above: null,
  colour_below: null
}
function analysis(ids: string[]): MeasuredReferenceAnalysis {
  return {
    section_index: 0,
    purpose: 'Decorative pattern',
    background: {
      type: 'solid',
      colours: ['#ffffff'],
      gradient: null,
      shared_with_header: false
    },
    edges: { top: edge, bottom: edge },
    elements: ids.map((id) => ({
      id,
      role: 'decorative_shape',
      group_id: null,
      paint_order: 0,
      shape: {
        corner_style: 'square',
        path: null,
        fill: 'solid',
        gradient: null,
        border: null,
        shadow: null
      },
      text: null,
      image_slot: null,
      overlaps: [],
      rotation_deg: 0,
      connector: null
    })),
    scene_briefs: [],
    missed: [],
    distinctive_details: ['Pattern'],
    unsupported: [],
    confidence: 1,
    notes_for_designer: ''
  } as MeasuredReferenceAnalysis
}
it('merges disjoint bounded batches and rejects omission, duplicate IDs and foreign scopes', () => {
  const scopes = cloneAnalysisScopes(section)
  expect(scopes.map((s) => s.length)).toEqual([25, 1])
  expect(
    mergeCloneAnalyses(section, scopes.map(analysis)).analysis.elements
  ).toHaveLength(26)
  expect(() => mergeCloneAnalyses(section, [analysis(scopes[0])])).toThrow(
    'batch_coverage'
  )
  expect(() =>
    mergeCloneAnalyses(section, [analysis(scopes[0]), analysis(['e0'])])
  ).toThrow('element_coverage')
})
