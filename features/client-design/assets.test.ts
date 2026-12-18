// @vitest-environment node
import { expect, it, vi } from 'vitest'
import sharp from 'sharp'
vi.mock('server-only', () => ({}))
import { assetDownloadError, normalizeClientImage } from './assets'

it('reduces oversized photos and preserves transparent artwork', async () => {
  for (const alpha of [1, 0.25]) {
    const bytes = await sharp({
      create: {
        width: 2200,
        height: 1600,
        channels: 4,
        background: { r: 180, g: 60, b: 30, alpha }
      }
    })
      .png()
      .toBuffer()
    // Remove the redundant alpha channel for the opaque fixture.
    const input =
      alpha === 1 ? await sharp(bytes).removeAlpha().png().toBuffer() : bytes
    const image = await normalizeClientImage(input)
    expect(image.contentType).toBe(alpha === 1 ? 'image/webp' : 'image/png')
    expect(await sharp(image.data).metadata()).toMatchObject({
      width: 1200,
      hasAlpha: alpha < 1
    })
  }
})

it('decodes an AVIF storefront response into an email-safe format', async () => {
  const input = await sharp({
    create: { width: 1600, height: 1000, channels: 3, background: '#b4732d' }
  })
    .avif()
    .toBuffer()
  const image = await normalizeClientImage(input)
  expect(image.contentType).toBe('image/webp')
  expect(await sharp(image.data).metadata()).toMatchObject({ width: 1200 })
})

it('distinguishes the upstream HTTP, timeout, size and type failures', () => {
  expect(
    assetDownloadError({ ok: false, failure: 'broken', status: 403 })
  ).toContain('HTTP 403')
  expect(assetDownloadError({ ok: false, failure: 'timeout' })).toContain(
    'timed out'
  )
  expect(assetDownloadError({ ok: false, failure: 'too_large' })).toContain(
    '20 MB'
  )
  expect(
    assetDownloadError({
      ok: false,
      failure: 'not_image',
      contentType: 'text/html'
    })
  ).toContain('text/html')
})
