// @vitest-environment node
import sharp from 'sharp'
import { describe, expect, it } from 'vitest'
import { composeProductScene } from './clone-compositor'
import { imageDigest } from './clone-quality'
const background = () =>
  sharp({
    create: { width: 200, height: 200, channels: 3, background: '#eef6ff' }
  })
    .png()
    .toBuffer()
async function cutout() {
  const product = await sharp({
    create: { width: 20, height: 24, channels: 4, background: '#e02345' }
  })
    .png()
    .toBuffer()
  return sharp({
    create: { width: 40, height: 40, channels: 4, background: '#00000000' }
  })
    .composite([{ input: product, left: 10, top: 8 }])
    .png()
    .toBuffer()
}
const placement = {
  productId: 'product',
  box: { x: 10, y: 10, width: 60, height: 60 },
  rotation: 0,
  z: 0
}
describe('real product compositing and integrity', () => {
  it('keeps actual product pixels and source provenance in a 2x scene', async () => {
    const source = await cutout(),
      before = imageDigest(source)
    const result = await composeProductScene({
      width: 100,
      height: 100,
      backdrop: await background(),
      products: [{ placement, cutout: source }]
    })
    const metadata = await sharp(result.png).metadata()
    expect([metadata.width, metadata.height]).toEqual([200, 200])
    expect(result.integrity[0].score).toBeGreaterThanOrEqual(0.95)
    expect(result.integrity[0].sourceDigests).toEqual([before])
    expect(imageDigest(source)).toBe(before)
  })
  it('rejects an opaque packshot, out-of-frame placement and a hidden product', async () => {
    const source = await cutout(),
      backdrop = await background()
    await expect(
      composeProductScene({
        width: 100,
        height: 100,
        backdrop,
        products: [{ placement, cutout: backdrop }]
      })
    ).rejects.toThrow('cutout')
    await expect(
      composeProductScene({
        width: 100,
        height: 100,
        backdrop,
        products: [
          {
            placement: { ...placement, box: { ...placement.box, x: -30 } },
            cutout: source
          }
        ]
      })
    ).rejects.toThrow('outside_slot')
    await expect(
      composeProductScene({
        width: 100,
        height: 100,
        backdrop,
        products: [
          { placement, cutout: source },
          {
            placement: { ...placement, productId: 'second', z: 1 },
            cutout: source
          }
        ]
      })
    ).rejects.toThrow('integrity_failed')
  })
})
