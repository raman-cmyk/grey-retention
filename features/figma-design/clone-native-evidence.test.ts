// @vitest-environment node
import { it, expect, vi } from 'vitest'
import sharp from 'sharp'
vi.mock('server-only', () => ({}))
vi.mock('./clone-runtime-source', () => ({
  originalFor: () => ({ source: Buffer.from('verified source'), blueprint: {} })
}))
vi.mock('./clone-images', () => ({
  referenceRegions: () => ({ width: 600, height: 100 })
}))
import { recordNativeCloneEvidence } from './clone-native-evidence'
import type { FigmaJob } from './jobs'
import type { CloneStageStore } from './clone-stage-store'
const job = {
  id: '11111111-1111-4111-8111-111111111111',
  lease_token: '22222222-2222-4222-8222-222222222222',
  tenant_id: '33333333-3333-4333-8333-333333333333',
  request: { workspaceBinding: { fileKey: 'brandfile' } }
} as unknown as FigmaJob
const figma = {
  fileKey: 'brandfile',
  frameId: '10:20',
  url: 'https://www.figma.com/design/brandfile?node-id=10-20'
}
async function preview(width = 600, height = 100) {
  return {
    mediaType: 'image/png',
    base64: (
      await sharp({
        create: { width, height, channels: 3, background: 'white' }
      })
        .png()
        .toBuffer()
    ).toString('base64')
  }
}
function ports() {
  const upload = vi.fn(async () => ({ error: null })),
    db = { storage: { from: () => ({ upload }) } } as never,
    store = {
      run: async (
        _key: unknown,
        _input: unknown,
        _schema: unknown,
        execute: () => unknown
      ) => execute()
    } as unknown as CloneStageStore
  return { db, store, upload }
}
it('stores actual previews only in the owning tenant/job prefix and binds native/source digests', async () => {
  const p = ports(),
    result = await recordNativeCloneEvidence(p.db, job, p.store, {
      action: 'native-result',
      job: job.id,
      lease: job.lease_token,
      round: 0,
      figma,
      previews: [await preview()]
    })
  expect(result.desktopPath).toMatch(
    new RegExp(
      '^' +
        job.tenant_id +
        '/' +
        job.id +
        '/preview-desktop-[a-f0-9]{64}\\.png$'
    )
  )
  expect(result.nativeDigest).toMatch(/^[a-f0-9]{64}$/)
  expect(result.phonePath).toBeNull()
  expect(p.upload).toHaveBeenCalledOnce()
})
it('rejects a foreign Figma file and altered preview geometry before any upload', async () => {
  const p = ports(),
    body = {
      action: 'native-result',
      job: job.id,
      lease: job.lease_token,
      round: 0,
      figma,
      previews: [await preview(599)]
    }
  await expect(
    recordNativeCloneEvidence(p.db, job, p.store, body)
  ).rejects.toThrow('invalid_preview')
  await expect(
    recordNativeCloneEvidence(p.db, job, p.store, {
      ...body,
      figma: {
        fileKey: 'foreign',
        frameId: '10:20',
        url: 'https://www.figma.com/design/foreign?node-id=10-20'
      }
    })
  ).rejects.toThrow('wrong_brand_file')
  expect(p.upload).not.toHaveBeenCalled()
})
