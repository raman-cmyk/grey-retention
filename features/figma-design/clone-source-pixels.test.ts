// @vitest-environment node
import { it, expect } from 'vitest'
import sharp from 'sharp'
import { detectCloneSection } from './clone-detection'
import { recoverCloneSourcePixels } from './clone-source-pixels'
import {
  rebindCloneSource,
  inheritedCloneFragment
} from './clone-source-rebind'
import { measuredReferenceAnalysisSchema } from './clone-reference-analysis-schema'
import { canonicalCloneElements } from './clone-canonical'
import type { MeasuredReferenceSection } from './clone-measure-reference'
async function fixture() {
  const png = await sharp(
    Buffer.from(
      '<svg width="400" height="100"><rect width="400" height="100" fill="white"/><path fill="black" d="M10 20h5v14h-5z M20 20h5v14h-5z M280 20h5v14h-5z M290 20h5v14h-5z"/></svg>'
    )
  )
    .png()
    .toBuffer()
  const box = { x: 10, y: 20, width: 285, height: 14 },
    words = [
      {
        id: 'left',
        text: 'Left',
        box: { x: 10, y: 20, width: 15, height: 14 },
        confidence: 0.3
      },
      {
        id: 'right',
        text: 'Right',
        box: { x: 280, y: 20, width: 15, height: 14 },
        confidence: 0.3
      }
    ],
    measurement = await detectCloneSection('s', png, [
      { id: 'line', text: 'Left Right', box, confidence: 0.3, words }
    ]),
    section: MeasuredReferenceSection = {
      id: 's',
      index: 0,
      box: { x: 0, y: 0, width: 400, height: 100 },
      png,
      measurement
    }
  const edge = {
      type: 'straight',
      path: null,
      colour_above: null,
      colour_below: null
    },
    analysis = measuredReferenceAnalysisSchema.parse({
      section_index: 0,
      purpose: 'Two columns',
      background: {
        type: 'solid',
        colours: ['#ffffff'],
        gradient: null,
        shared_with_header: false
      },
      edges: { top: edge, bottom: edge },
      elements: measurement.elements.map((e) => ({
        id: e.id,
        role: e.id === 'line' ? 'body' : 'solid_background',
        group_id: null,
        paint_order: e.id === 'line' ? 1 : 0,
        shape: {
          corner_style: 'square',
          path: e.shape_id,
          fill: e.shape_id ? 'solid' : 'none',
          gradient: null,
          border: null,
          shadow: null
        },
        text:
          e.id === 'line'
            ? {
                case: 'Title',
                align: 'left',
                line_count: 1,
                live: true,
                runs: [
                  {
                    text: 'Left Right',
                    font_category: 'sans',
                    weight: 400,
                    italic: false,
                    colour: '#000000',
                    word_ids: ['left', 'right']
                  }
                ]
              }
            : null,
        image_slot: null,
        overlaps: [],
        rotation_deg: e.rotation_deg,
        connector: null
      })),
      scene_briefs: [],
      missed: [],
      distinctive_details: ['Separate columns'],
      unsupported: [],
      confidence: 0.9,
      notes_for_designer: ''
    })
  return { section, analysis }
}
it('splits an OCR line spanning opposite columns, preserves each source run, and keeps low lexical confidence explicit', async () => {
  const { section, analysis } = await fixture(),
    next = await recoverCloneSourcePixels(section, analysis, []),
    fragments = next.measurement.elements.filter((e) => e.split_from)
  expect(fragments).toHaveLength(2)
  expect(fragments.every((e) => e.text_geometry_verified)).toBe(true)
  expect(fragments[0].words[0].confidence).toBe(0.3)
  expect(
    (await recoverCloneSourcePixels(next, analysis, [])).measurement
  ).toEqual(next.measurement)
  const result = rebindCloneSource(section, next, analysis, [])
  expect(result.status).toBe('analysed')
  expect(result.replaced.find((e) => e.id === 'line')?.owners).toHaveLength(2)
  expect(
    canonicalCloneElements(result.section, result.analysis)
      .filter((e) => e.text)
      .map((e) => e.box.width)
  ).toEqual([15, 15])
})
it('does not inherit a badge label onto a disconnected amount or certify an empty image as text ink', async () => {
  const { section, analysis } = await fixture(),
    next = await recoverCloneSourcePixels(section, analysis, []),
    fragment = next.measurement.elements.find((e) => e.split_from)!
  analysis.elements.find((e) => e.id === 'line')!.role = 'badge'
  expect(
    inheritedCloneFragment({ ...fragment, ocr_text: '$20' }, analysis)
  ).toBeNull()
  const blank = await sharp({
      create: { width: 400, height: 100, channels: 3, background: 'white' }
    })
      .png()
      .toBuffer(),
    empty = await recoverCloneSourcePixels(
      { ...section, png: blank },
      analysis,
      []
    )
  expect(
    empty.measurement.elements
      .filter((e) => e.words.length)
      .some((e) => e.text_geometry_verified)
  ).toBe(false)
})
it('retires an old group only when every raw member is owned by the new measured text', async () => {
  const { section, analysis } = await fixture()
  section.measurement.warnings = []
  const line = section.measurement.elements.find((e) => e.id === 'line')!
  line.text_geometry_verified = true
  const group = {
    ...structuredClone(line),
    id: 'old-group',
    words: [],
    ocr_text: '',
    kind_guess: 'shape' as const,
    member_ids: ['raw-a', 'raw-b']
  }
  section.measurement.elements.push(group)
  const label = structuredClone(analysis.elements.find((e) => e.id === 'line')!)
  analysis.elements.push({
    ...label,
    id: 'old-group',
    role: 'decorative_shape',
    text: null
  })
  const next = { ...section, measurement: structuredClone(section.measurement) }
  next.measurement.elements = next.measurement.elements.filter(
    (e) => e.id !== group.id
  )
  next.measurement.elements.find((e) => e.id === 'line')!.member_ids = [
    'line',
    'raw-a',
    'raw-b'
  ]
  expect(rebindCloneSource(section, next, analysis, []).status).toBe('analysed')
  next.measurement.elements.find((e) => e.id === 'line')!.member_ids = [
    'line',
    'raw-a'
  ]
  expect(() => rebindCloneSource(section, next, analysis, [])).toThrow(
    'clone_rebind_coverage'
  )
})
