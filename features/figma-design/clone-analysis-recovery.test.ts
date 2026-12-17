// @vitest-environment node
import { it, expect, vi } from 'vitest'
vi.mock('server-only', () => ({}))
import { recoverMeasuredAnalysis } from './clone-analysis-recovery'
import type { MeasuredReferenceSection } from './clone-measure-reference'
import type { FigmaJob } from './jobs'
const section: MeasuredReferenceSection = {
  id: 's1',
  index: 0,
  box: { x: 0, y: 0, width: 10, height: 10 },
  png: Buffer.from('unit crop'),
  measurement: {
    version: '2026-12-16.3',
    section_id: 's1',
    source_digest: 'a'.repeat(64),
    width: 10,
    height: 10,
    elements: [],
    shapes: [],
    warnings: [],
    coverage_certified: false
  }
}
const edge = {
    type: 'straight',
    path: null,
    colour_above: null,
    colour_below: null
  },
  output = {
    section_index: 0,
    purpose: 'Whitespace',
    background: {
      type: 'solid',
      colours: ['#ffffff'],
      gradient: null,
      shared_with_header: false
    },
    edges: { top: edge, bottom: edge },
    elements: [],
    scene_briefs: [],
    missed: [],
    distinctive_details: ['Empty paper area'],
    unsupported: [],
    confidence: 1,
    notes_for_designer: ''
  }
function db(rows: unknown[]) {
  const filters: unknown[][] = [],
    q = {
      select: () => q,
      eq: (...args: unknown[]) => {
        filters.push(args)
        return q
      },
      in: (...args: unknown[]) => {
        filters.push(args)
        return q
      },
      order: () => q,
      limit: async () => ({ data: rows, error: null })
    }
  return { client: { from: () => q } as never, filters }
}
it('recovers one recorded successful Gemini answer and refuses absent or ambiguous receipts', async () => {
  const job = { id: 'job', tenant_id: 'tenant', request: {} } as FigmaJob,
    known = db([{ output }])
  expect(
    await recoverMeasuredAnalysis(
      known.client,
      job,
      section,
      'clone:job:analyse:s1:1'
    )
  ).toMatchObject({ section_index: 0 })
  expect(known.filters).toEqual(
    expect.arrayContaining([
      ['tenant_id', 'tenant'],
      ['provider', 'gemini'],
      ['verdict', 'ok'],
      ['caller_key', ['clone:job:analyse:s1:1', 'clone:job:analyse:s1']]
    ])
  )
  expect(
    await recoverMeasuredAnalysis(db([]).client, job, section, 'key')
  ).toBeNull()
  expect(
    await recoverMeasuredAnalysis(
      db([{ output }, { output }]).client,
      job,
      section,
      'key'
    )
  ).toBeNull()
  await expect(
    recoverMeasuredAnalysis(
      db([{ output: { ...output, section_index: 3 } }]).client,
      job,
      section,
      'key'
    )
  ).rejects.toThrow('wrong_section')
})
