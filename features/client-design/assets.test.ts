// @vitest-environment node
import { expect, it, vi } from 'vitest'
import sharp from 'sharp'
vi.mock('server-only', () => ({}))
const rows = vi.hoisted(() => vi.fn())
vi.mock('@/lib/supabase/service', () => ({
  createServiceClient: () => ({
    from: () => ({ select: () => ({ eq: rows }) })
  })
}))
vi.mock('./config', () => ({ connectorOrigin: () => 'https://gros.example' }))
import {
  assetDownloadError,
  emailSafeImage,
  normalizeClientImage,
  ownLogoRead,
  registeredAssetUrls
} from './assets'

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

it('serves stored WebP artwork in a format Klaviyo can import', async () => {
  for (const alpha of [undefined, 0.5]) {
    const webp = await sharp({
      create: {
        width: 40,
        height: 20,
        channels: alpha ? 4 : 3,
        background: { r: 180, g: 60, b: 30, ...(alpha ? { alpha } : {}) }
      }
    })
      .webp()
      .toBuffer()
    const image = await emailSafeImage(
      new Blob([new Uint8Array(webp)], { type: 'image/webp' })
    )
    const { format } = await sharp(
      Buffer.from(await image.body.arrayBuffer())
    ).metadata()
    expect(`image/${format}`).toBe(image.type)
    expect(image.type).toBe(alpha ? 'image/png' : 'image/jpeg')
  }
  const png = new Blob(['png'], { type: 'image/png' })
  expect((await emailSafeImage(png)).body).toBe(png)
})

it('trusts only the finished images of this workspace and job', async () => {
  const asset = (id: string, more: object = {}) => ({
    id,
    path: `tenant/job/${id}.png`,
    role: 'design',
    source_url: 'upload:file.png',
    uploaded_at: '2026-12-27T10:00:00Z',
    ...more
  })
  rows.mockResolvedValue({
    error: null,
    data: [
      asset('done'),
      asset('pending', { uploaded_at: null }),
      asset('foreign', { path: 'other/job/foreign.png' }),
      asset('catalog', {
        role: 'catalog',
        source_url: 'https://sample.example/a.png',
        uploaded_at: null
      })
    ]
  })
  await expect(registeredAssetUrls('tenant', 'job')).resolves.toEqual(
    new Set([
      'https://gros.example/api/client-design/assets/done',
      'https://gros.example/api/client-design/assets/catalog'
    ])
  )
  expect(rows).toHaveBeenCalledWith('job_id', 'job')
  rows.mockResolvedValue({ error: { message: 'down' }, data: null })
  await expect(registeredAssetUrls('tenant', 'job')).rejects.toThrow(
    'could not be checked'
  )
})

it('reads an uploaded logo from its file and leaves other addresses alone', async () => {
  const id = '6f9619ff-8b86-4d01-b42d-00cf4fc964ff'
  const download = vi.fn().mockResolvedValue({
    data: new Blob([new Uint8Array([1, 2])]),
    error: null
  })
  const from = vi.fn(() => ({ download }))
  const db = { storage: { from } } as never
  const origin = 'https://gros.example'
  expect(ownLogoRead(db, origin, 'https://cdn.example/logo.png')).toEqual({})
  const { read } = ownLogoRead(db, origin, `${origin}/api/brand/logo/${id}`)
  expect(await read!()).toEqual(new Uint8Array([1, 2]))
  expect(from).toHaveBeenCalledWith('brand-logos')
  expect(download).toHaveBeenCalledWith(`${id}.png`)
})
