// @vitest-environment node
import { describe, it, expect, vi } from 'vitest'
vi.mock('server-only', () => ({}))
import sharp from 'sharp'
import { brandVisualAssets } from './visual-assets'
const asset = {
  id: 'photo',
  kind: 'brand_photo' as const,
  label: 'Brand product',
  url: 'https://brand.example/a.png',
  active: true,
  details: {}
}
const archive = {
  tenantId: '11111111-1111-4111-8111-111111111111',
  name: 'Example',
  knowledge: {},
  assets: [
    asset,
    asset,
    { ...asset, id: 'second', url: 'https://brand.example/b.png' }
  ]
}
describe('actual brand visual input for the reference planner', () => {
  it('shows every unique archived image and maps sheet cells back to owned URLs', async () => {
    const bytes = await sharp({
      create: { width: 2, height: 2, channels: 3, background: '#ff0000' }
    })
      .png()
      .toBuffer()
    const fetch = vi.fn(async () => ({ ok: true as const, bytes }))
    const sheets = await brandVisualAssets(archive, ['brand.example'], {
      fetch
    })
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(sheets[0].assets.map((a) => [a.url, a.column, a.row])).toEqual([
      [asset.url, 0, 0],
      ['https://brand.example/b.png', 1, 0]
    ])
    const metadata = await sharp(
      Buffer.from(sheets[0].image.base64, 'base64')
    ).metadata()
    expect(metadata.width).toBe(1024)
    expect(metadata.height).toBe(256)
  })
  it('blocks failed image reads and oversized archives rather than pretending URLs were inspected', async () => {
    await expect(
      brandVisualAssets(archive, ['brand.example'], {
        fetch: async () => ({ ok: false, failure: 'broken' })
      })
    ).rejects.toThrow('visual unavailable')
    await expect(
      brandVisualAssets(
        {
          ...archive,
          assets: Array.from({ length: 113 }, (_, i) => ({
            ...asset,
            url: 'https://brand.example/' + i + '.png'
          }))
        },
        []
      )
    ).rejects.toThrow('chunked planning')
  })
})
