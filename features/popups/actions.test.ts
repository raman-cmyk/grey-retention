import { beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
const mocks = vi.hoisted(() => ({
  context: vi.fn(),
  db: vi.fn(),
  rpc: vi.fn(),
  chosen: vi.fn(),
  brand: vi.fn(),
  revalidate: vi.fn(),
  redirect: vi.fn(),
  fresh: vi.fn(),
  used: vi.fn()
}))
vi.mock('@/features/auth/application/request-context', () => ({
  requireRequestContext: mocks.context
}))
vi.mock('@/lib/supabase/server', () => ({ createClient: mocks.db }))
vi.mock('@/lib/env/server', () => ({
  getServerEnvironment: () => ({ AUTH_MODE: 'supabase' })
}))
vi.mock('next/cache', () => ({ revalidatePath: mocks.revalidate }))
vi.mock('next/navigation', () => ({ redirect: mocks.redirect }))
vi.mock('./data', async (original) => ({
  ...(await original<typeof import('./data')>()),
  readPublishedTemplate: mocks.chosen,
  readBrandInputs: mocks.brand,
  storeImages: mocks.used
}))
vi.mock('./photo-now', () => ({ freshPhotos: mocks.fresh }))
import { checkTemplate, chooseStyle, saveTemplate } from './actions'
import { compileTemplate } from './compile'

const templateId = '00000000-0000-4000-8000-000000000010'
const popupId = '00000000-0000-4000-8000-000000000011'
const tenantId = '00000000-0000-4000-8000-000000000101'
const input = () => ({
  templateId: null,
  meta: {
    title: 'Split popup',
    description: '',
    category: 'Signup',
    tags: [],
    coverUrl: ''
  },
  html: '<h1>Hello</h1>',
  css: '',
  schema: { colors: [], texts: [], nextClass: null },
  note: ''
})
beforeEach(() => {
  vi.clearAllMocks()
  mocks.used.mockResolvedValue(new Set())
  mocks.fresh.mockImplementation(async (_t: string, photos: unknown) => ({
    photos,
    preferred: null
  }))
  mocks.context.mockResolvedValue({
    kind: 'client',
    tenantId,
    tenantRole: 'owner',
    tenantName: 'Meadow',
    timezone: 'UTC'
  })
  mocks.db.mockResolvedValue({ rpc: mocks.rpc })
  mocks.redirect.mockImplementation((href) => {
    throw new Error(`redirect:${href}`)
  })
  mocks.rpc.mockResolvedValue({ data: popupId, error: null })
  mocks.chosen.mockResolvedValue({
    template: { id: templateId, title: 'Split', category: 'Signup', tags: [] },
    version: {
      version: 3,
      compiled: compileTemplate({
        html: '<h1 data-gros-slot="heading">Original</h1>',
        css: ''
      }).compiled
    }
  })
  mocks.brand.mockResolvedValue({
    brandName: 'Meadow',
    domain: null,
    logo: null,
    colors: ['#345621'],
    fonts: [],
    photos: [],
    codes: [],
    maxDiscountPercent: 20,
    lists: []
  })
})

describe('admin adds a popup to the library', () => {
  it('saves and publishes through one atomic command, then refreshes the owner library', async () => {
    mocks.rpc.mockResolvedValue({
      data: { id: templateId, version: 1 },
      error: null
    })
    await expect(saveTemplate({ ...input(), publish: true })).rejects.toThrow(
      `redirect:/admin/popups/${templateId}?saved=1`
    )
    expect(mocks.context).toHaveBeenCalledWith('admin')
    expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith(
      'save_popup_template_to_library',
      expect.objectContaining({
        source_html: '<h1>Hello</h1>',
        compiler_version: 2
      })
    )
    expect(mocks.revalidate).toHaveBeenCalledWith('/popups')
  })
  it('can still save a private draft', async () => {
    mocks.rpc.mockResolvedValue({
      data: { id: templateId, version: 1 },
      error: null
    })
    await expect(saveTemplate(input())).rejects.toThrow('redirect:')
    expect(mocks.rpc).toHaveBeenCalledWith(
      'save_popup_template',
      expect.anything()
    )
  })
  it('refuses unsafe markup and malformed publish input before any write', async () => {
    expect(
      await saveTemplate({
        ...input(),
        publish: true,
        html: '<script>alert(1)</script>'
      })
    ).toHaveProperty('error')
    expect(
      await saveTemplate({ ...input(), publish: 'yes' as unknown as boolean })
    ).toHaveProperty('error')
    expect(mocks.rpc).not.toHaveBeenCalled()
  })
})

describe('Use this', () => {
  it('reads just the selected published template and pins generation to that version and session workspace', async () => {
    await expect(chooseStyle(templateId)).rejects.toThrow(
      `redirect:/popups/${popupId}/ready?made=1`
    )
    expect(mocks.chosen).toHaveBeenCalledExactlyOnceWith(
      expect.anything(),
      templateId
    )
    expect(mocks.brand).toHaveBeenCalledWith(
      expect.anything(),
      tenantId,
      expect.objectContaining({ tenantRole: 'owner' })
    )
    expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith(
      'create_brand_popup_from_version',
      expect.objectContaining({
        t: tenantId,
        template: templateId,
        expected_version: 3,
        content: expect.objectContaining({
          values: expect.objectContaining({ heading: 'Join the Meadow list' })
        })
      })
    )
  })
  it('sets everything up by itself: the best approved code, the main list and a plain name (POP-AUTO-101)', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-15T10:00:00Z'))
    mocks.brand.mockResolvedValue({
      brandName: 'Sample Store',
      domain: 'shop.example.com',
      logo: null,
      colors: ['#345621'],
      fonts: [],
      photos: [],
      codes: [
        {
          id: '00000000-0000-4000-8000-00000000c010',
          code: 'WELCOME10',
          percent: 10,
          expiresAt: null
        },
        {
          id: '00000000-0000-4000-8000-00000000c020',
          code: 'WELCOME20',
          percent: 20,
          expiresAt: null
        }
      ],
      maxDiscountPercent: 20,
      lists: [
        { id: 'LstVip', name: 'VIP early access', optIn: 'single' },
        { id: 'LstNews', name: 'Newsletter', optIn: 'double' }
      ],
      privacyUrl: 'https://shop.example.com/policies/privacy-policy'
    })
    try {
      await expect(chooseStyle(templateId)).rejects.toThrow('redirect:')
    } finally {
      vi.useRealTimers()
    }
    const args = mocks.rpc.mock.calls[0]![1] as {
      name: string
      content: {
        offer: { code: string; percent: number }
        list: { id: string }
        origins: string[]
        values: { privacyUrl: string; consentText: string }
      }
    }
    expect(args.name).toBe('Sample Store · Sign-up · Dec 2026')
    expect(args.content.offer).toMatchObject({ code: 'WELCOME20', percent: 20 })
    expect(args.content.list.id).toBe('LstNews')
    expect(args.content.origins).toEqual(['https://shop.example.com'])
    expect(args.content.values.privacyUrl).toBe(
      'https://shop.example.com/policies/privacy-policy'
    )
    expect(args.content.values.consentText).toContain('Sample Store')
  })
  it('POP-IMG-101: checks the candidate photos now and gives the popup a clean one no other popup shows', async () => {
    const clean = {
      hasText: false,
      textCoverage: 0,
      type: 'lifestyle' as const,
      hasBadgesOrArrows: false,
      hasWatermark: false,
      focalX: 0.4,
      focalY: 0.3
    }
    const photos = [
      {
        url: 'https://cdn.example.com/a.jpg',
        kind: 'product',
        source: 'catalog',
        bestseller: 1
      },
      {
        url: 'https://cdn.example.com/b.jpg',
        kind: 'product',
        source: 'catalog',
        bestseller: 2
      },
      {
        url: 'https://cdn.example.com/c.jpg',
        kind: 'lifestyle',
        source: 'site'
      }
    ]
    mocks.brand.mockResolvedValue({
      brandName: 'Sample Store',
      domain: 'shop.example.com',
      logo: null,
      colors: ['#345621'],
      fonts: [],
      photos,
      codes: [],
      maxDiscountPercent: 20,
      lists: []
    })
    mocks.used.mockResolvedValue(new Set(['https://cdn.example.com/a.jpg']))
    // The check on the spot finds a.jpg and b.jpg clean.
    mocks.fresh.mockImplementation(async (_t: string, list: typeof photos) => ({
      photos: list.map((p) =>
        p.url === 'https://cdn.example.com/c.jpg' ? p : { ...p, check: clean }
      ),
      preferred: null
    }))
    await expect(chooseStyle(templateId)).rejects.toThrow('redirect:')
    expect(mocks.fresh).toHaveBeenCalledWith(
      tenantId,
      photos,
      expect.anything(),
      expect.objectContaining({ brandName: 'Sample Store' })
    )
    const args = mocks.rpc.mock.calls[0]![1] as {
      content: {
        values: { image: string }
        imageUnchecked?: unknown
        imageFocus?: unknown
      }
    }
    // a.jpg is already in another popup: a different clean one.
    expect(args.content.values.image).toBe('https://cdn.example.com/b.jpg')
    expect(args.content.imageUnchecked).toBeUndefined()
    expect(args.content.imageFocus).toEqual({
      url: 'https://cdn.example.com/b.jpg',
      x: 40,
      y: 30
    })
  })
  it('rejects staff before looking at templates or brand data', async () => {
    mocks.context.mockResolvedValue({ tenantId, tenantRole: 'staff' })
    expect(await chooseStyle(templateId)).toHaveProperty(
      'error',
      'Only the owner or an admin can change popups.'
    )
    expect(mocks.chosen).not.toHaveBeenCalled()
    expect(mocks.rpc).not.toHaveBeenCalled()
  })
  it('does not create drafts for withdrawn or unknown templates', async () => {
    mocks.chosen.mockResolvedValue(null)
    expect(await chooseStyle(templateId)).toHaveProperty('error')
    expect(mocks.brand).not.toHaveBeenCalled()
    expect(mocks.rpc).not.toHaveBeenCalled()
  })
  it('does not silently swap the design shown on a stale library page', async () => {
    expect(await chooseStyle(templateId, 2)).toHaveProperty(
      'error',
      'This popup design changed. Reload the library and choose it again.'
    )
    expect(mocks.brand).not.toHaveBeenCalled()
    expect(mocks.rpc).not.toHaveBeenCalled()
  })
  it('shows the version conflict if the admin changed the design during generation', async () => {
    mocks.rpc.mockResolvedValue({
      data: null,
      error: {
        code: 'PT409',
        message:
          'This popup design changed. Reload the library and choose it again.'
      }
    })
    expect(await chooseStyle(templateId)).toEqual({
      error:
        'This popup design changed. Reload the library and choose it again.'
    })
    expect(mocks.redirect).not.toHaveBeenCalled()
  })
})

describe('admin brand preview uses the selected style', () => {
  it('shows signup copy for a plain template and retains the original reference', async () => {
    const result = await checkTemplate({
      html: '<h1 data-gros-slot="heading">Original heading</h1>',
      css: '',
      schema: null
    })
    expect(result).toHaveProperty('preview')
    if (!('preview' in result)) return
    expect(result.preview).toContain('Join the Sample brand list')
    expect(result.preview).not.toContain('Pick 3 cards')
    expect(result.reference).toContain('Original heading')
  })
  it('shows question copy when the style asks questions', async () => {
    const result = await checkTemplate({
      html: '<div>Question decoration</div>',
      css: '',
      schema: null,
      questions: true
    })
    expect(result).toHaveProperty('preview')
    if (!('preview' in result)) return
    expect(result.preview).toContain(
      'Answer 3 quick questions to unlock your reward'
    )
    expect(result.preview).not.toContain('Pick 3 cards')
  })
})
