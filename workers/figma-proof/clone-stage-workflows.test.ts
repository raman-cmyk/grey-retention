// @vitest-environment node
import { it, expect, vi } from 'vitest'
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
vi.mock('../../features/figma-design/clone-runtime-source.ts', () => ({
  hydrated: async (_job: unknown, data: { sections: unknown[] }) =>
    data.sections
}))
vi.mock('./clone-ocr.mjs', () => ({
  referenceTextDetector: vi.fn(() => {
    throw Error('OCR must not rerun on resume')
  })
}))
import { analyseMeasuredClone } from './clone-analysis-workflow.mjs'
import type { FigmaJob } from '../../features/figma-design/jobs'
import type { NativeTextSpec } from '../../features/figma-design/clone-native-text'
import { measureNativeCloneText } from './clone-text-fit.mjs'
import { planMeasuredClone } from './clone-planning-workflow.mjs'
it('keeps the file-bound native font cache separate from the server inventory receipt across resumes', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'clone-font-resume-'))
  try {
    const folder = join(directory, 'clones', 'synthetic-job'),
      fonts = [{ family: 'Brand', style: 'Regular' }]
    await mkdir(folder, { recursive: true })
    await writeFile(
      join(folder, 'font-inventory.json'),
      JSON.stringify({ fileKey: 'synthetic-file', fonts })
    )
    const call = async (body: { action: string }) =>
        body.action === 'map'
          ? { output: { slots: [] }, problems: [] }
          : body.action === 'fonts'
            ? { probes: [] }
            : body.action === 'copy'
              ? { output: { copy: [] }, specs: [] }
              : body.action === 'fit'
                ? { pass: false, problems: [], failed: [] }
                : { stored: true },
      input = {
        directory,
        job: { id: 'synthetic-job', tenant_id: 'synthetic-tenant' } as FigmaJob,
        binding: {
          fileKey: 'synthetic-file',
          pages: [{ id: '1:1' }, { id: '1:2' }, { id: '1:3' }]
        },
        sessionId: 'unused',
        sections: [{ id: 's1' }],
        call,
        measureText: async () => []
      }
    await planMeasuredClone(input)
    await planMeasuredClone(input)
    expect(
      JSON.parse(await readFile(join(folder, 'font-inventory.json'), 'utf8'))
    ).toEqual({ fileKey: 'synthetic-file', fonts })
    expect(
      JSON.parse(
        await readFile(join(folder, 'font-inventory-server.json'), 'utf8')
      )
    ).toEqual({ stored: true })
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})
it('resumes the persisted measurement revision instead of replaying the originally supplied revision', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'clone-resume-'))
  try {
    const folder = join(directory, 'clones', 'synthetic-job')
    await mkdir(folder, { recursive: true })
    const sections = [{ id: 's1', measurement: { elements: [{ id: 'e1' }] } }]
    await writeFile(
      join(folder, 'measurements.json'),
      JSON.stringify({ revision: 2, measurements: { sections } })
    )
    const call = vi.fn(async (body: { action: string; revision?: number }) =>
      body.action === 'measure'
        ? { stored: true }
        : { output: { status: 'analysed', reasons: [] } }
    )
    const result = await analyseMeasuredClone({
      directory,
      job: { id: 'synthetic-job' } as FigmaJob,
      call,
      initial: { revision: 1, measurements: { sections } }
    })
    expect(result.revision).toBe(2)
    expect(call.mock.calls[0][0]).toMatchObject({
      action: 'measure',
      revision: 2
    })
    expect(
      call.mock.calls.filter(([x]) => x.action === 'analyse')
    ).toHaveLength(1)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})
it('measures actual font-probe specs and stops after four failed copy rounds without designing a section', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'clone-plan-'))
  try {
    const spec = { id: 'probe-spec' } as NativeTextSpec,
      measureText = vi.fn(
        async (input: Parameters<typeof measureNativeCloneText>[0]) => {
          void input
          return []
        }
      ),
      requests: { action: string; batch?: number }[] = [],
      call = vi.fn(async (body: { action: string; batch?: number }) => {
        requests.push(body)
        if (body.action === 'map') {
          if (body.batch === 0) {
            expect(requests.slice(0, 4)).toMatchObject([
              { action: 'font-inventory' },
              { action: 'map', round: 0 },
              { action: 'refresh-assets', round: 0 },
              { action: 'map', round: 0, batch: 0 }
            ])
            return { batchComplete: true }
          }
          if (!requests.some((request) => request.batch === 0))
            return { batchCount: 1, pending: [0] }
          return { output: { slots: [] }, problems: [] }
        }
        if (body.action === 'fonts') return { probes: [{ spec }] }
        if (body.action === 'copy') return { output: { copy: [] }, specs: [] }
        if (body.action === 'fit')
          return { pass: false, problems: ['too long'], failed: [] }
        return { stored: true }
      })
    const result = await planMeasuredClone({
      directory,
      job: { id: 'synthetic-job', tenant_id: 'synthetic-tenant' } as FigmaJob,
      binding: {
        fileKey: 'synthetic',
        pages: [{ id: '1:1' }, { id: '1:2' }, { id: '1:3' }]
      },
      sessionId: 'synthetic-session',
      sections: [{ id: 's1' }],
      call,
      measureText,
      readFonts: async () => [{ family: 'Brand', style: 'Regular' }]
    })
    expect(measureText.mock.calls[0][0].specs).toEqual([spec])
    expect(call.mock.calls.filter(([x]) => x.action === 'copy')).toHaveLength(4)
    expect(call.mock.calls.filter(([x]) => x.action === 'design')).toHaveLength(
      0
    )
    expect(result.status).toBe('flagged')
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})
