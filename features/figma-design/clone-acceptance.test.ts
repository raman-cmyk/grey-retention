// @vitest-environment node
import { it, expect, vi } from 'vitest'
vi.mock('server-only', () => ({}))
const m = vi.hoisted(() => ({ enabled: vi.fn(), read: vi.fn() }))
vi.mock('./clone-stage-store', () => ({
  readCloneRuntime: m.enabled,
  CloneStageStore: class {
    read = m.read
  }
}))
import { requireCloneAcceptance } from './clone-acceptance'
import { imageDigest } from './clone-quality'
import type { FigmaJob, FigmaReceipt } from './jobs'
it('requires final quality evidence bound to exact source, saved frame, preview and HTML', async () => {
  const job = {
      tenant_id: 'tenant',
      request: {
        intent: 'exact-clone',
        referenceImage: { base64: Buffer.from('source').toString('base64') }
      }
    } as unknown as FigmaJob,
    receipt = {
      draft: { html: 'actual html' },
      figma: { fileKey: 'file', frameId: '1:2' }
    } as FigmaReceipt,
    previews = [
      { base64: Buffer.from('actual preview').toString('base64') },
      { base64: Buffer.from('actual phone').toString('base64') }
    ]
  m.enabled.mockResolvedValue({ enabled: true })
  m.read.mockRejectedValueOnce(
    Error('clone_prerequisite_incomplete:acceptance')
  )
  await expect(
    requireCloneAcceptance({} as never, job, receipt, previews)
  ).rejects.toThrow('prerequisite')
  const proof = {
    pass: true,
    fileKey: 'file',
    frameId: '1:2',
    htmlDigest: imageDigest(Buffer.from('actual html')),
    nativeDigest: imageDigest(Buffer.from('actual preview')),
    phoneDigest: imageDigest(Buffer.from('actual phone')),
    sourceDigest: imageDigest(Buffer.from('source')),
    exportSsim: 0.96,
    round: 0
  }
  m.read.mockResolvedValue(proof)
  await expect(
    requireCloneAcceptance({} as never, job, receipt, previews)
  ).resolves.toBeUndefined()
  await expect(
    requireCloneAcceptance(
      {} as never,
      job,
      { ...receipt, draft: { ...receipt.draft, html: 'changed' } },
      previews
    )
  ).rejects.toThrow('receipt_mismatch')
})
