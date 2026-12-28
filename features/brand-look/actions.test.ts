import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
const m = vi.hoisted(() => ({
  context: vi.fn(),
  rpc: vi.fn(),
  upload: vi.fn(),
  remove: vi.fn(),
  raster: vi.fn(),
  origin: vi.fn()
}))
vi.mock('@/features/auth/application/request-context', () => ({
  requireRequestContext: m.context
}))
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({ rpc: m.rpc })
}))
vi.mock('@/lib/supabase/service', () => ({
  createServiceClient: () => ({
    storage: { from: () => ({ upload: m.upload, remove: m.remove }) }
  })
}))
vi.mock('@/features/client-design/uploads', () => ({
  rasterizeArtwork: m.raster
}))
vi.mock('@/features/client-design/config', () => ({
  connectorOrigin: m.origin
}))

import { saveBrandColors, saveBrandFonts, saveBrandLogo } from './actions'

const tenantId = '00000000-0000-4000-8000-000000000101'
const form = (values: Record<string, string | File | string[]>) => {
  const data = new FormData()
  for (const [key, value] of Object.entries(values))
    for (const v of Array.isArray(value) ? value : [value]) data.append(key, v)
  return data
}
const picture = () => new File(['x'], 'logo.png', { type: 'image/png' })

beforeEach(() => {
  m.context.mockResolvedValue({ tenantId, tenantRole: 'owner' })
  m.rpc.mockResolvedValue({ data: null, error: null })
  m.upload.mockResolvedValue({ error: null })
  m.raster.mockResolvedValue(Buffer.from('png'))
  m.origin.mockReturnValue('https://gros.example')
})
afterEach(() => vi.resetAllMocks())

describe('the owner’s look (UI-BRAND-6)', () => {
  it('is the owner’s alone', async () => {
    m.context.mockResolvedValue({ tenantId, tenantRole: 'staff' })
    const refused = { error: 'Only the workspace owner can change the look.' }
    expect(await saveBrandLogo({}, form({}))).toEqual(refused)
    expect(await saveBrandColors({}, form({}))).toEqual(refused)
    expect(await saveBrandFonts({}, form({}))).toEqual(refused)
    expect(m.rpc).not.toHaveBeenCalled()
  })

  it('keeps his logo and gives emails its address', async () => {
    const result = await saveBrandLogo(
      {},
      form({ appearance: 'dark', logo: picture() })
    )
    expect(result.message).toMatch(/^Logo saved/)
    const [path] = m.upload.mock.calls[0]!
    expect(path).toMatch(/^[0-9a-f-]{36}\.png$/)
    expect(m.rpc).toHaveBeenCalledWith('set_brand_logo', {
      t: tenantId,
      appearance: 'dark',
      url: `https://gros.example/api/brand/logo/${path.slice(0, -4)}`
    })
  })

  it('goes back to the website’s logo without a file', async () => {
    await saveBrandLogo({}, form({ appearance: 'light', reset: '1' }))
    expect(m.rpc).toHaveBeenCalledWith('set_brand_logo', {
      t: tenantId,
      appearance: 'light',
      url: null
    })
    expect(m.upload).not.toHaveBeenCalled()
  })

  it('refuses no file, too big a file and a file that is no picture', async () => {
    const save = (logo: File) =>
      saveBrandLogo({}, form({ appearance: 'light', logo }))
    expect((await save(new File([], ''))).error).toMatch(/^Choose a picture/)
    expect(
      (await save(new File([new Uint8Array(4_000_001)], 'a.png'))).error
    ).toMatch(/under 4 MB/)
    m.raster.mockRejectedValue(new Error('no'))
    expect((await save(picture())).error).toMatch(/could not be read/)
    expect(m.upload).not.toHaveBeenCalled()
  })

  it('leaves no file behind when the database refuses the logo', async () => {
    m.rpc.mockResolvedValue({
      error: { code: '23514', message: 'Add your website first' }
    })
    const result = await saveBrandLogo(
      {},
      form({ appearance: 'light', logo: picture() })
    )
    expect(result.error).toMatch(/^Add your website under Voice/)
    expect(m.remove).toHaveBeenCalledWith([m.upload.mock.calls[0]![0]])
  })

  it('saves colors in order, however he writes them', async () => {
    const result = await saveBrandColors(
      {},
      form({ revision: '3', color: ['1D3B2F', '#fff'] })
    )
    expect(result.message).toMatch(/^Colors saved/)
    expect(m.rpc).toHaveBeenCalledWith('save_brand_colors', {
      t: tenantId,
      expected_revision: 3,
      colors: ['#1d3b2f', '#ffffff']
    })
  })

  it('names the color it cannot read, and a change in another window', async () => {
    expect(
      await saveBrandColors({}, form({ revision: '3', color: ['green'] }))
    ).toEqual({ error: '“green” is not a color. Write it like #1D3B2F.' })
    expect(m.rpc).not.toHaveBeenCalled()
    m.rpc.mockResolvedValue({ error: { code: 'PT409', message: 'stale' } })
    expect(
      (await saveBrandColors({}, form({ revision: '3', color: ['#fff'] })))
        .error
    ).toMatch(/changed in another window/)
  })

  it('saves which font is used where; empty is the website’s', async () => {
    await saveBrandFonts({}, form({ heading: 'Canela', body: '' }))
    expect(m.rpc).toHaveBeenCalledWith('choose_brand_fonts', {
      t: tenantId,
      heading: 'Canela',
      body: null
    })
    m.rpc.mockResolvedValue({
      error: { code: '23514', message: 'Choose a font from your website' }
    })
    expect(
      (await saveBrandFonts({}, form({ heading: 'X', body: '' }))).error
    ).toMatch(/not on your website any more/)
  })
})
