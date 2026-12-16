// @vitest-environment node
import { describe, it, expect, vi } from 'vitest'
import {
  validateMeasuredAnalysis,
  bindMeasuredAnalysis,
  analyseMeasuredReference
} from './clone-reference-analysis'
import type { MeasuredReferenceAnalysis } from './clone-reference-analysis-schema'
import type { MeasuredReferenceSection } from './clone-measure-reference'
import { cloneMeasurementVersion } from './clone-detection'
import { CloneStages } from './clone-loop'
import { InMemoryRunLog } from '@/features/agents/runtime'
const box = { x: 10, y: 10, width: 80, height: 20 }
function fixture() {
  const section: MeasuredReferenceSection = {
    index: 0,
    id: 's1',
    box: { x: 0, y: 0, width: 100, height: 100 },
    png: Buffer.from('actual crop'),
    measurement: {
      version: cloneMeasurementVersion,
      section_id: 's1',
      source_digest: 'a'.repeat(64),
      width: 100,
      height: 100,
      warnings: [],
      coverage_certified: false,
      shapes: [],
      elements: [
        {
          id: 'text',
          bbox: box,
          kind_guess: 'text',
          ocr_text: 'Hello',
          confidence: 1,
          est_font_px: 28,
          colours: ['#111111'],
          rotation_deg: null,
          corner_radius: null,
          border: null,
          subject_coverage: null,
          subject_centre: null,
          words: [
            {
              id: 'w1',
              box,
              text: 'Hello',
              confidence: 1,
              ink_colour: '#111111',
              ink_density: 0.4,
              cap_height_px: 20
            }
          ],
          measured: true,
          provenance: 'ocr',
          shape_id: null
        }
      ]
    }
  }
  const edge = {
    type: 'straight' as const,
    path: null,
    colour_above: null,
    colour_below: null
  }
  const analysis: MeasuredReferenceAnalysis = {
    section_index: 0,
    purpose: 'A heading',
    background: {
      type: 'solid',
      colours: ['#ffffff'],
      gradient: null,
      shared_with_header: false
    },
    edges: { top: edge, bottom: edge },
    elements: [
      {
        id: 'text',
        role: 'headline',
        group_id: null,
        paint_order: 1,
        shape: {
          corner_style: 'square',
          path: null,
          fill: 'none',
          gradient: null,
          border: null,
          shadow: null
        },
        text: {
          case: 'Title',
          align: 'left',
          line_count: 1,
          live: true,
          runs: [
            {
              text: 'Hello',
              font_category: 'sans',
              weight: 700,
              italic: false,
              colour: '#111111',
              word_ids: ['w1']
            }
          ]
        },
        image_slot: null,
        overlaps: [],
        rotation_deg: null,
        connector: null
      }
    ],
    scene_briefs: [],
    missed: [],
    distinctive_details: ['One dark headline'],
    unsupported: [],
    confidence: 1,
    notes_for_designer: ''
  }
  return { section, analysis }
}
describe('measured reference Analyst authority', () => {
  it('keeps code geometry separate from semantic labels', () => {
    const f = fixture(),
      r = validateMeasuredAnalysis(f.analysis, f.section)
    expect(r.geometry[0].bbox).toEqual(box)
    expect(r.status).toBe('analysed')
    expect(r.coverageCertified).toBe(false)
  })
  it('rejects dropped or invented element IDs', () => {
    const f = fixture()
    f.analysis.elements[0].id = 'invented'
    expect(() => validateMeasuredAnalysis(f.analysis, f.section)).toThrow(
      'element_coverage'
    )
  })
  it('rejects model-proposed rotation', () => {
    const f = fixture()
    f.analysis.elements[0].rotation_deg = -4
    expect(() => validateMeasuredAnalysis(f.analysis, f.section)).toThrow(
      'changed_rotation'
    )
  })
  it('binds redundant model fields to code evidence before strict validation', () => {
    const f = fixture()
    f.analysis.elements[0].rotation_deg = -4
    f.analysis.elements[0].text!.runs[0].text = 'Invented'
    const result = bindMeasuredAnalysis(f.analysis, f.section)
    expect(result.analysis.elements[0].rotation_deg).toBeNull()
    expect(result.analysis.elements[0].text!.runs[0].text).toBe('Hello')
    expect(f.analysis.elements[0].rotation_deg).toBe(-4)
    expect(result.status).toBe('analysed')
    f.analysis.elements[0].text!.runs[0].word_ids = ['invented']
    expect(() => bindMeasuredAnalysis(f.analysis, f.section)).toThrow(
      'unmeasured_text_run'
    )
  })
  it('rejects a made-up path', () => {
    const f = fixture()
    f.analysis.edges.top = {
      ...f.analysis.edges.top,
      type: 'curved',
      path: 'made-up'
    }
    expect(() => validateMeasuredAnalysis(f.analysis, f.section)).toThrow(
      'unknown_shape'
    )
  })
  it('rejects fake word IDs and missing measured text', () => {
    const f = fixture()
    f.analysis.elements[0].text!.runs[0].word_ids = ['not-measured']
    expect(() => validateMeasuredAnalysis(f.analysis, f.section)).toThrow(
      'unmeasured_text_run'
    )
    f.analysis.elements[0].text = null
    expect(() => validateMeasuredAnalysis(f.analysis, f.section)).toThrow(
      'missing_text_runs'
    )
  })
  it('rejects source text rewritten under valid measured word IDs', () => {
    const f = fixture()
    f.analysis.elements[0].text!.runs[0].text = 'Different brand copy'
    expect(() => validateMeasuredAnalysis(f.analysis, f.section)).toThrow(
      'rewrote_source_text'
    )
  })
  it('persists a successful sibling when another provider call fails', async () => {
    const f = fixture(),
      save = vi.fn(async () => {}),
      ai = vi
        .fn()
        .mockResolvedValueOnce({
          ok: true,
          content: f.analysis,
          provider: 'gemini',
          model: 'test',
          costMicro: 1,
          inputTokens: 1,
          outputTokens: 1,
          settled: true
        })
        .mockResolvedValueOnce({ ok: false, code: 'timeout' })
    await expect(
      analyseMeasuredReference(
        [f.section, { ...f.section, id: 's2', index: 1 }],
        {
          tenantId: null,
          industry: null,
          callerKey: 'fixture',
          memory: { rulesFor: async () => [], brandBook: async () => null },
          log: new InMemoryRunLog(),
          ai
        },
        new CloneStages('source', null, async () => {}),
        { save }
      )
    ).rejects.toThrow('unresolved')
    expect(save).toHaveBeenCalledTimes(1)
    expect(save).toHaveBeenCalledWith(
      f.section,
      expect.objectContaining({ status: 'analysed' })
    )
  })
  it('requires a scene brief for every designed image', () => {
    const f = fixture()
    f.analysis.elements[0].role = 'scene_artwork'
    expect(() => validateMeasuredAnalysis(f.analysis, f.section)).toThrow(
      'missing_scene_brief'
    )
  })
  it('does not turn a missed bbox into measured geometry', () => {
    const f = fixture()
    f.analysis.missed = [
      {
        temp_id: 'missing',
        role: 'connector_arrow',
        bbox: { x: 1, y: 1, width: 5, height: 5 },
        measured: false,
        why_missed: 'Faint arrow'
      }
    ]
    const r = validateMeasuredAnalysis(f.analysis, f.section)
    expect(r.status).toBe('needs-remeasurement')
    expect(r.geometry).toHaveLength(1)
    expect(r.reasons.join(' ')).toContain('Faint arrow')
  })
  it('flags a curve without a code path and bounds missing candidates', () => {
    const f = fixture()
    f.analysis.edges.top.type = 'curved'
    expect(
      validateMeasuredAnalysis(f.analysis, f.section).reasons.join(' ')
    ).toContain('no measured path')
    f.analysis.missed = [
      {
        temp_id: 'outside',
        role: 'other',
        bbox: { x: 99, y: 99, width: 5, height: 5 },
        measured: false,
        why_missed: 'Unverified'
      }
    ]
    expect(() => validateMeasuredAnalysis(f.analysis, f.section)).toThrow(
      'outside_section'
    )
  })
  it('replays successful calls without another model charge and rejects fake evidence', async () => {
    const f = fixture(),
      ai = vi.fn(async () => ({
        ok: true as const,
        content: f.analysis,
        provider: 'gemini' as const,
        model: 'test',
        costMicro: 1,
        inputTokens: 1,
        outputTokens: 1,
        settled: true
      }))
    const context = {
      tenantId: null,
      industry: null,
      callerKey: 'fixture',
      memory: { rulesFor: async () => [], brandBook: async () => null },
      log: new InMemoryRunLog(),
      ai
    }
    const stages = new CloneStages('source', null, async () => {})
    await analyseMeasuredReference([f.section], context, stages)
    await analyseMeasuredReference([f.section], context, stages)
    expect(ai).toHaveBeenCalledTimes(1)
    const fake = {
      ...context,
      ai: async () => ({
        ok: true as const,
        content: f.analysis,
        provider: 'fake' as const,
        model: 'fake',
        costMicro: 0,
        inputTokens: 0,
        outputTokens: 0,
        settled: true
      })
    }
    await expect(
      analyseMeasuredReference(
        [f.section],
        fake,
        new CloneStages('fresh', null, async () => {})
      )
    ).rejects.toThrow('requires_gemini')
  })
  it('requires reconciliation after an unresolved provider call', async () => {
    const f = fixture(),
      ai = vi.fn(async () => ({ ok: false as const, code: 'timeout' as const }))
    const context = {
      tenantId: null,
      industry: null,
      callerKey: 'fixture',
      memory: { rulesFor: async () => [], brandBook: async () => null },
      log: new InMemoryRunLog(),
      ai
    }
    const stages = new CloneStages('source', null, async () => {})
    await expect(
      analyseMeasuredReference([f.section], context, stages)
    ).rejects.toThrow('unresolved')
    await expect(
      analyseMeasuredReference([f.section], context, stages)
    ).rejects.toThrow('reconciliation')
    expect(ai).toHaveBeenCalledTimes(1)
  })
})
