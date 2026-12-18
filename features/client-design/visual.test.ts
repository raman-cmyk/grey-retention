// @vitest-environment node
import { expect, it, vi } from 'vitest'
import sharp from 'sharp'
vi.mock('server-only', () => ({}))
import { designDiagnosticVisual, designVisual, visualDigest } from './visual'

it('sends one complete reference screenshot with its original dimensions and hash', async () => {
  const screenshot = await sharp({
    create: { width: 375, height: 2582, channels: 3, background: '#5043a5' }
  })
    .jpeg()
    .toBuffer()
  const result = await designVisual(screenshot, { example: true })
  expect(result.brief).toMatchObject({
    example: true,
    visual: {
      width: 375,
      height: 2582,
      format: 'full_screenshot',
      sha256: visualDigest(screenshot)
    }
  })
  expect(result.images).toHaveLength(1)
  expect(Buffer.from(result.images[0]!.data, 'base64')).toEqual(screenshot)
})

it('reduces an oversized canvas proportionally and includes the bottom of the email', async () => {
  const footer = await sharp({
    create: { width: 375, height: 1000, channels: 3, background: '#e7b45e' }
  })
    .png()
    .toBuffer()
  const screenshot = await sharp({
    create: { width: 375, height: 10000, channels: 3, background: '#353b6f' }
  })
    .composite([{ input: footer, left: 0, top: 9000 }])
    .png()
    .toBuffer()
  const result = await designVisual(screenshot, {})
  expect(result.images).toHaveLength(1)
  const full = sharp(Buffer.from(result.images[0]!.data, 'base64'))
  expect(await full.metadata()).toMatchObject({ width: 300, height: 8000 })
  const [red, green, blue] = await full
    .extract({ left: 150, top: 7900, width: 1, height: 1 })
    .raw()
    .toBuffer()
  expect(red).toBeGreaterThan(210)
  expect(green).toBeGreaterThan(160)
  expect(blue).toBeLessThan(110)
})

it('keeps the full draft first and returns diagnostic detail for a failed review', async () => {
  const screenshot = await sharp({
    create: { width: 375, height: 2582, channels: 3, background: '#5043a5' }
  })
    .jpeg()
    .toBuffer()
  const result = await designDiagnosticVisual(screenshot, {
    qa: { passed: false }
  })
  expect(result.brief).toMatchObject({ tiles: 3, qa: { passed: false } })
  expect(result.images).toHaveLength(4)
  expect(Buffer.from(result.images[0]!.data, 'base64')).toEqual(screenshot)
  expect(
    await sharp(Buffer.from(result.images[1]!.data, 'base64')).metadata()
  ).toMatchObject({ width: 375, height: 860 })
})
