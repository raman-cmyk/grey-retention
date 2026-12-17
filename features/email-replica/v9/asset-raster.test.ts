// @vitest-environment node
import { expect, it } from 'vitest'
import sharp from 'sharp'
import { cropV9Asset, rasterizeV9Vector } from './asset-raster'

it('bakes the 600 × 900 hero at 3× and blends its last row into the next section', async () => {
  const photo = await sharp({
    create: { width: 768, height: 1280, channels: 3, background: '#996531' }
  })
    .png()
    .toBuffer()
  const png = await cropV9Asset(photo, {
    slot_box_px: { w: 600, h: 900 },
    zoom: 770 / 600,
    focal_point: { x: 0.48, y: 0.4 },
    fade_edge: { edge: 'bottom', to: '#1E1208', from_pct: 78 },
    note: 'Sandbox crop specifications'
  })
  const meta = await sharp(png).metadata()
  expect(meta).toMatchObject({ width: 1800, height: 2700, format: 'png' })
  const bottom = await sharp(png)
    .extract({ left: 0, top: 2699, width: 1, height: 1 })
    .removeAlpha()
    .raw()
    .toBuffer()
  expect([...bottom]).toEqual([30, 18, 8])
})

it('rasterizes a local vector at 3× and refuses active or nonlocal SVG', async () => {
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 10"><path d="M0 5H15M11 1L15 5L11 9" fill="none" stroke="#000"/></svg>'
  const image = await rasterizeV9Vector(svg, 16, 10)
  expect(await sharp(image).metadata()).toMatchObject({ width: 48, height: 30 })
  await expect(
    rasterizeV9Vector(
      '<svg><image href="https://x.example/image.png"/></svg>',
      16,
      10
    )
  ).rejects.toThrow('unsupported markup')
})
