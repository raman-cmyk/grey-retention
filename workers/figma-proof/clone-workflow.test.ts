// @vitest-environment node
import { it, expect, vi } from 'vitest'
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
vi.mock('server-only', () => ({}))
import { runMeasuredClone } from './clone-workflow.mjs'
import type { FigmaJob } from '../../features/figma-design/jobs'

const id = '11111111-1111-4111-8111-111111111111',
  tenant = '22222222-2222-4222-8222-222222222222'
const job = {
  id,
  tenant_id: tenant,
  actor_id: id,
  consumer_kind: 'reference_campaign',
  consumer_id: id,
  consumer_revision: 1,
  state: 'leased',
  result: null,
  error: null,
  lease_token: id,
  lease_until: '2030-01-01T00:00:00Z',
  request: {
    cloneV2: true,
    intent: 'exact-clone',
    planKey: 'team::12345',
    workspaceBinding: {
      tenantId: tenant,
      fileKey: 'synthetic-file',
      planKey: 'team::12345',
      pages: [
        { id: '1:1', name: 'Guidelines' },
        { id: '1:2', name: 'References' },
        { id: '1:3', name: 'Campaigns' }
      ]
    }
  }
} as FigmaJob
it('publishes actual saved native evidence before independent reviews and never exports a failed design', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'clone-engine-'))
  try {
    const folder = join(directory, 'clones', id)
    await mkdir(folder, { recursive: true })
    await writeFile(
      join(folder, 'figma-desktop.png'),
      Buffer.from('actual-saved-render')
    )
    const events: string[] = [],
      call = vi.fn(async (body: Record<string, unknown>) => {
        events.push(String(body.action))
        return body.action === 'review-whole'
          ? { pass: false }
          : { sectionId: 's1', pass: true }
      }),
      finishExport = vi.fn(),
      result = await runMeasuredClone({
        directory,
        job,
        call,
        sessionId: 'existing-session',
        source: async () => ({
          status: 'prepared',
          sections: [{ id: 's1' }],
          objectMasks: {}
        }),
        plan: async () => ({
          status: 'planned',
          folder,
          mapRound: 0,
          copyRound: 0,
          designs: [{ section: { id: 's1' } }]
        }),
        build: async () => ({
          fileKey: 'synthetic-file',
          url: 'https://www.figma.com/design/synthetic-file?node-id=2-3',
          pageId: '1:3',
          assembly: { rootId: '2:3' },
          evidence: { sections: [] },
          sections: [{}],
          assetReceipts: {}
        }),
        glyphs: async () => {
          events.push('glyphs')
        },
        finishExport
      })
    expect(result.status).toBe('flagged')
    expect(events.indexOf('native-result')).toBeLessThan(
      events.indexOf('review-section')
    )
    expect(events.indexOf('glyphs')).toBeLessThan(
      events.indexOf('review-section')
    )
    expect(
      call.mock.calls.find(([b]) => b.action === 'native-result')?.[0]
    ).toMatchObject({
      previews: [
        { base64: Buffer.from('actual-saved-render').toString('base64') }
      ],
      figma: { frameId: '2:3' }
    })
    expect(finishExport).not.toHaveBeenCalled()
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})
it('propagates a budget pause before native construction and refuses a foreign brand file', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'clone-pause-'))
  try {
    const build = vi.fn(),
      call = vi.fn(async () => ({})),
      source = async () => ({
        status: 'prepared',
        sections: [],
        objectMasks: {}
      }),
      plan = async () => {
        throw Error('clone_budget_paused:300000:100000')
      }
    await expect(
      runMeasuredClone({
        directory,
        job,
        call,
        source,
        plan,
        build,
        sessionId: 'existing'
      })
    ).rejects.toThrow('clone_budget_paused')
    expect(build).not.toHaveBeenCalled()
    await expect(
      runMeasuredClone({
        directory,
        job: { ...job, tenant_id: id },
        call,
        source,
        plan,
        build
      })
    ).rejects.toThrow('wrong_workspace_binding')
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})
