// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runBrandDesign } from './brand-workflow.mjs'
import {
  workspaceRevision,
  workspaceSchema
} from '@/features/figma-design/workspace'
import { forStorage } from '@/features/email/design-engine/stored'
import {
  blueprint,
  section,
  text,
  button
} from '@/features/email/design-engine/fixtures'
const workspace = workspaceSchema.parse({
  tenantId: '11111111-1111-4111-8111-111111111111',
  name: 'Example',
  site: 'https://brand.example',
  bookVersion: 1,
  book: '{}',
  colors: { ink: '#222222', paper: '#ffffff', accent: '#123456' },
  fonts: ['Inter'],
  logos: [],
  guidelines: []
})
const input = {
  workspace,
  planKey: 'team::12345',
  jobId: '22222222-2222-4222-8222-222222222222',
  referenceId: '33333333-3333-4333-8333-333333333333',
  swap: {
    source: forStorage(
      blueprint({
        sections: [
          section({
            items: [
              text({ role: 'logo' }),
              text({ role: 'headline' }),
              button()
            ]
          })
        ]
      })
    ),
    brand: {
      name: workspace.name,
      site: workspace.site,
      ink: '#222222',
      background: '#ffffff',
      accent: '#123456',
      dark: '#222222',
      headingFont: 'Inter',
      bodyFont: 'Inter',
      logo: null
    },
    products: [],
    words: {
      headline: ['Something new'],
      body: ['Made for you.'],
      button: ['Explore']
    },
    rules: { offer: null, maxDiscountPercent: 0 }
  }
}
describe('durable brand reference workflow', () => {
  it('checkpoints a complete job and replay performs no external writes', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'gros-brand-'))
    let calls = 0
    try {
      const perform = async (...args: unknown[]) => {
        const [directory, stage] = args as [string, string]
        calls++
        await writeFile(join(directory, stage + '.intent.json'), '{}')
        let data: unknown
        if (stage.endsWith('-identity'))
          data = {
            whoami: {
              plans: [{ key: input.planKey, seat: 'Full', tier: 'pro' }]
            }
          }
        if (stage.endsWith('-file')) data = { file_key: 'fixture-key' }
        if (stage.endsWith('-session'))
          data = { sessionId: '44444444-4444-4444-8444-444444444444' }
        if (stage.endsWith('-guidelines'))
          data = {
            tenantId: workspace.tenantId,
            revision: workspaceRevision(workspace),
            pages: [{ id: '1:1' }, { id: '1:2' }, { id: '1:3' }]
          }
        if (stage.endsWith('-reference'))
          data = {
            jobId: input.jobId,
            frames: [{ id: '2:1' }],
            missingAssets: []
          }
        if (stage.endsWith('-campaign'))
          data = {
            jobId: input.jobId,
            frames: [
              { id: '3:1', width: 600 },
              { id: '3:2', width: 375 }
            ],
            missingAssets: []
          }
        if (stage.endsWith('-readback'))
          data = {
            frames: [600, 375].map((width, i) => ({
              id: '3:' + (i + 1),
              width,
              height: 100,
              textCount: 1,
              brandRevision: workspaceRevision(workspace),
              reference: input.referenceId,
              overflows: []
            }))
          }
        return {
          execution: { costUsd: 0 },
          provider: { structuredContent: data }
        }
      }
      expect((await runBrandDesign(dir, input, perform)).passed).toBe(true)
      expect(calls).toBe(7)
      expect((await runBrandDesign(dir, input, perform)).passed).toBe(true)
      expect(calls).toBe(7)
      const changed = { ...input, workspace: { ...workspace, bookVersion: 2 } }
      await expect(runBrandDesign(dir, changed, perform)).rejects.toThrow(
        'job_changed_or_invalid'
      )
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
  it('refuses a cross-brand stored binding before invoking any tool', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'gros-brand-'))
    try {
      const p = join(dir, 'brands', workspace.tenantId)
      await mkdir(p, { recursive: true })
      await writeFile(
        join(p, 'workspace.json'),
        JSON.stringify({ tenantId: 'another-brand', planKey: input.planKey })
      )
      await expect(runBrandDesign(dir, input)).rejects.toThrow(
        'wrong_workspace_binding'
      )
      expect(
        JSON.parse(await readFile(join(p, 'workspace.json'), 'utf8')).tenantId
      ).toBe('another-brand')
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})
