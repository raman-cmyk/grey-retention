// @vitest-environment node
import { it, expect } from 'vitest'
import sharp from 'sharp'
import { nativeFlatColour, nativeSlicePixels } from './clone-hybrid-pixels'
it('keeps native 2x pixels, handles subpixel slices, and rejects out-of-frame coordinates', async () => {
  const png = await sharp({
    create: { width: 200, height: 100, channels: 3, background: '#123456' }
  })
    .png()
    .toBuffer()
  expect(await nativeFlatColour(png)).toBe('#123456')
  const slice = await nativeSlicePixels(png, {
    x: 10,
    y: 5,
    width: 20,
    height: 10
  })
  expect(await sharp(slice).metadata()).toMatchObject({ width: 40, height: 20 })
  expect(
    await sharp(
      await nativeSlicePixels(png, {
        x: 99.9,
        y: 49.9,
        width: 0.1,
        height: 0.1
      })
    ).metadata()
  ).toMatchObject({ width: 1, height: 1 })
  await expect(
    nativeSlicePixels(png, { x: 99, y: 0, width: 2, height: 10 })
  ).rejects.toThrow('outside_render')
  const graphic = await sharp(png)
    .composite([
      {
        input: Buffer.from(
          '<svg width="200" height="100"><rect width="20" height="20" fill="white"/></svg>'
        )
      }
    ])
    .png()
    .toBuffer()
  expect(await nativeFlatColour(graphic)).toBeNull()
})
