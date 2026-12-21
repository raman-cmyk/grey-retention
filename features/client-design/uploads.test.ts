// @vitest-environment node
import { expect, it, vi } from 'vitest'
import sharp from 'sharp'
vi.mock('server-only', () => ({}))
import { rasterizeArtwork } from './uploads'

it('stores self-contained SVG artwork as a PNG', async () => {
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="20"><path d="M0 10 Q40 0 80 10" stroke="#332211" fill="none"/></svg>'
  const image = await rasterizeArtwork(Buffer.from(svg), 'image/svg+xml')
  expect(await sharp(image).metadata()).toMatchObject({
    format: 'png',
    width: 80,
    height: 20,
    hasAlpha: true
  })
  await expect(
    rasterizeArtwork(
      Buffer.from(
        '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="20"><image href="https://example.com/asset.png"/></svg>'
      ),
      'image/svg+xml'
    )
  ).rejects.toThrow(/unsupported markup/)
})
