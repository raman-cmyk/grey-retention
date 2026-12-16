// @vitest-environment node
import { describe, it, expect, vi } from 'vitest'
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  brandArchiveSchema,
  archiveRevision,
  archiveUrls,
  knowledgeParts,
  archiveCanvasCode
} from './archive'
import { syncBrandArchive } from '@/workers/figma-proof/archive-workflow.mjs'
const tenantId = '11111111-1111-4111-8111-111111111111'
const archive = brandArchiveSchema.parse({
  tenantId,
  name: 'Fixture',
  assets: Array.from({ length: 65 }, (_, i) => ({
    id: String(i),
    kind: i === 0 ? 'logo' : 'brand_photo',
    label: 'Asset ' + i,
    url: 'https://brand.example/' + (i % 61) + '.jpg',
    active: true,
    details: { position: i }
  })),
  knowledge: { brandBook: { voice: 'x'.repeat(19000) } }
})
describe('complete brand archive', () => {
  it('retains all 65 records, deduplicates only identical image URLs, and keeps all knowledge bytes', () => {
    expect(archive.assets).toHaveLength(65)
    expect(archiveUrls(archive)).toHaveLength(61)
    expect(
      knowledgeParts(archive)
        .map((p) => p.text)
        .join('')
    ).toBe(JSON.stringify(archive.knowledge.brandBook, null, 2))
    const code = archiveCanvasCode(archive, {}, 0, 1)
    expect(code).toContain('Asset 0')
    expect(code).toContain('Asset 61')
  })
  it('replays a completed archive with no network/tool calls', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'gros-full-archive-')),
      folder = join(dir, 'brands', tenantId)
    try {
      await mkdir(folder, { recursive: true })
      await writeFile(
        join(folder, 'workspace.json'),
        JSON.stringify({ tenantId, fileKey: 'fixture' })
      )
      const revision = archiveRevision(archive)
      await writeFile(
        join(folder, 'archive-' + revision + '.json'),
        JSON.stringify({
          revision,
          done: true,
          totalRecords: 65,
          totalImages: 61,
          complete: true
        })
      )
      const perform = vi.fn(() => {
        throw Error('should not call')
      })
      expect(
        await syncBrandArchive(dir, { archive, sessionId: 'session' }, perform)
      ).toMatchObject({ complete: true, totalImages: 61 })
      expect(perform).not.toHaveBeenCalled()
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})
