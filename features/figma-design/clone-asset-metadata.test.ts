// @vitest-environment node
import { it, expect, vi } from 'vitest'
vi.mock('server-only', () => ({}))
import sharp from 'sharp'
import { cloneAssetMetadata } from './clone-asset-metadata'
import { brandVisualAssets } from './visual-assets'
it('measures actual alpha and rejects opaque photos as cutout evidence', async () => {
  const png = await sharp(
    Buffer.from(
      '<svg width="100" height="100"><rect x="30" y="20" width="40" height="60" fill="red"/></svg>'
    )
  )
    .png()
    .toBuffer()
  const meta = await cloneAssetMetadata(png)
  expect(meta.hasUsefulTransparency).toBe(true)
  expect(meta.subjectCoverage).toBeCloseTo(0.24)
  expect(meta.subjectCentre?.x).toBeCloseTo(0.495)
  expect(meta.edgeClipped).toBe(false)
  const opaque = await sharp(png)
    .flatten({ background: '#ffffff' })
    .png()
    .toBuffer()
  expect((await cloneAssetMetadata(opaque)).hasUsefulTransparency).toBe(false)
  const inspect = vi.fn(cloneAssetMetadata),
    fetch = vi.fn(async () => ({ ok: true as const, bytes: png }))
  const sheets = await brandVisualAssets(
    {
      tenantId: '11111111-1111-4111-8111-111111111111',
      name: 'Synthetic',
      assets: [
        {
          id: 'one',
          kind: 'cutout',
          label: 'Test',
          url: 'https://brand.example/a.png',
          active: true,
          details: {}
        }
      ],
      knowledge: {}
    },
    ['brand.example'],
    { fetch },
    inspect
  )
  expect(fetch).toHaveBeenCalledOnce()
  expect(inspect).toHaveBeenCalledWith(png)
  expect(sheets[0].assets[0].metadata?.sourceDigest).toBe(meta.sourceDigest)
})
