// @vitest-environment node
import { it, expect, vi } from 'vitest'
vi.mock('../../features/figma-design/clone-runtime-source.ts', () => ({
  hydrated: async (_job: unknown, data: { sections: unknown[] }) =>
    data.sections,
  latestSectionAnalysis: vi.fn()
}))
import { prepareMeasuredClone } from './clone-source-workflow.mjs'
import type { FigmaJob } from '../../features/figma-design/jobs'
it('resumes the authoritative prepared revision and exact masks without OCR, analysis or segmentation calls', async () => {
  const section = { id: 's1', measurement: { source_digest: 'a'.repeat(64) } },
    mask = { objects: ['real-pixel-mask'] },
    call = vi.fn(async (b: Record<string, unknown>) => {
      if (b.action === 'source-state')
        return {
          status: 'prepared',
          measureKey: 'measure:3',
          regions: [
            {
              id: 's1',
              sourceDigest: 'a'.repeat(64),
              objectsKey: 'objects-refined:s1:1'
            }
          ]
        }
      if (b.action === 'read')
        return {
          output: b.key === 'measure:3' ? { sections: [section] } : mask
        }
      throw Error('must not replay a paid source step')
    }),
    analyse = vi.fn(),
    refine = vi.fn()
  const result = await prepareMeasuredClone({
    directory: 'unused',
    job: {} as FigmaJob,
    call,
    analyse,
    refine
  })
  expect(result.sections).toEqual([section])
  expect(result.objectMasks.s1).toEqual(mask)
  expect(analyse).not.toHaveBeenCalled()
  expect(refine).not.toHaveBeenCalled()
  expect(call.mock.calls.map(([b]) => b.action)).toEqual([
    'source-state',
    'read',
    'read'
  ])
})
it('rejects a source digest inconsistent with the saved manifest', async () => {
  const call = vi.fn(async (b: Record<string, unknown>) =>
    b.action === 'source-state'
      ? {
          status: 'prepared',
          measureKey: 'measure:3',
          regions: [{ id: 's1', sourceDigest: 'a'.repeat(64) }]
        }
      : {
          output: {
            sections: [
              { id: 's1', measurement: { source_digest: 'b'.repeat(64) } }
            ]
          }
        }
  )
  await expect(
    prepareMeasuredClone({ directory: 'unused', job: {} as FigmaJob, call })
  ).rejects.toThrow('clone_source_manifest_changed')
})
