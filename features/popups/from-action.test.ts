// @vitest-environment node
import sharp from 'sharp'
import { beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
const m = vi.hoisted(() => ({
  context: vi.fn(),
  rpc: vi.fn(),
  setup: vi.fn(),
  pictures: vi.fn(),
  run: vi.fn(),
  gate: vi.fn(),
  gallery: vi.fn(),
  link: vi.fn()
}))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('next/navigation', () => ({
  redirect: (to: string) => {
    throw Object.assign(new Error(to), { digest: `NEXT_REDIRECT;${to}` })
  }
}))
vi.mock('@/features/auth/application/request-context', () => ({
  requireRequestContext: m.context
}))
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({ rpc: m.rpc })
}))
vi.mock('@/lib/supabase/service', () => ({ createServiceClient: () => ({}) }))
vi.mock('@/features/ai/run', () => ({ runAi: vi.fn() }))
vi.mock('@/features/ai/setup', () => ({
  aiSetup: m.setup,
  aiTakesPictures: m.pictures,
  cappedAiEnv: vi.fn()
}))
vi.mock('@/features/agents/runtime', () => ({ runAgent: m.run }))
vi.mock('./klaviyo-gate', () => ({ klaviyoGate: m.gate }))
vi.mock('./photo-now', () => ({
  freshPhotos: async (_: string, photos: unknown[]) => ({
    photos,
    preferred: null
  })
}))
vi.mock('./from-source', async (real) => ({
  ...(await real<typeof import('./from-source')>()),
  picturesFromLink: m.link
}))
vi.mock('./data', () => ({
  untyped: (db: unknown) => db,
  readGallery: m.gallery,
  storeImages: async () => new Set(),
  readBrandInputs: async () => ({
    brandName: 'Field & Co',
    domain: 'shop.example.com',
    logo: null,
    colors: ['#0b7a3b'],
    fonts: [],
    photos: [],
    codes: [],
    maxDiscountPercent: 20,
    lists: []
  })
}))
import { compileTemplate, parseSchema } from './compile'
import { popupFrom } from './from-action'
import { splitStyles } from './samples/split'

const tenantId = '00000000-0000-4000-8000-000000000010'
const answer = {
  popup: true,
  picture: 1,
  first: 'email',
  style: 0,
  photo: 'top',
  align: 'center',
  corners: 'soft',
  button: 'pill',
  outline: false,
  headline: 'normal',
  caps: false,
  tone: 'light',
  words: {
    heading: 'Come on in',
    body: 'News from the workshop, twice a month.',
    button: 'Join',
    dismiss: 'Not now'
  },
  questions: []
}
const withPicture = async () => {
  const form = new FormData()
  const bytes = await sharp({
    create: { width: 600, height: 400, channels: 3, background: '#eee' }
  })
    .png()
    .toBuffer()
  form.set('picture', new File([new Uint8Array(bytes)], 'a.png'))
  return form
}
const withLink = (link: string) => {
  const form = new FormData()
  form.set('link', link)
  return form
}

beforeEach(() => {
  vi.clearAllMocks()
  m.context.mockResolvedValue({
    tenantRole: 'owner',
    tenantId,
    timezone: 'UTC'
  })
  m.setup.mockReturnValue({ ready: true, provider: 'anthropic' })
  m.pictures.mockReturnValue(true)
  m.gate.mockResolvedValue('open')
  m.rpc.mockResolvedValue({ data: 'new-popup', error: null })
  m.run.mockResolvedValue({ ok: true, provider: 'anthropic', output: answer })
  m.gallery.mockResolvedValue(
    splitStyles.map((s) => ({
      template: s,
      version: {
        version: 3,
        compiled: compileTemplate({
          html: s.html,
          css: s.css,
          schema: parseSchema(s.schema)
        }).compiled
      }
    }))
  )
})

describe('Make it mine', () => {
  it('saves a draft of the brand’s own and opens it', async () => {
    await expect(popupFrom(await withPicture())).rejects.toThrow(
      '/popups/new-popup'
    )
    const [name, args] = m.rpc.mock.calls[0]!
    expect(name).toBe('create_brand_popup_from_version')
    expect(args).toMatchObject({
      t: tenantId,
      expected_version: 3,
      content: {
        values: { signupHeading: 'Come on in', submitLabel: 'Join' },
        look: { photo: 'top', opensOnEmail: true }
      }
    })
    const [, input] = m.run.mock.calls[0]!
    expect(input).toMatchObject({ brandName: 'Field & Co', offer: null })
    expect(input.images).toHaveLength(1)
  })
  it('refuses staff before anything is opened', async () => {
    m.context.mockResolvedValue({ tenantRole: 'member', tenantId })
    expect(await popupFrom(withLink('https://a.example.com'))).toHaveProperty(
      'error'
    )
    expect(m.link).not.toHaveBeenCalled()
    expect(m.run).not.toHaveBeenCalled()
  })
  it('opens nothing without an AI that sees pictures', async () => {
    m.setup.mockReturnValue({ ready: true, provider: 'fake' })
    const result = await popupFrom(withLink('https://a.example.com'))
    expect(result.error).toContain('cannot look at pictures')
    expect(m.link).not.toHaveBeenCalled()
  })
  it('asks for a screenshot when no popup can be seen', async () => {
    m.link.mockResolvedValue({ ok: false, why: 'empty' })
    expect((await popupFrom(withLink('a.example.com'))).error).toContain(
      'screenshot'
    )
    expect(m.run).not.toHaveBeenCalled()
    m.run.mockResolvedValue({
      ok: true,
      provider: 'anthropic',
      output: { ...answer, popup: false }
    })
    expect((await popupFrom(await withPicture())).error).toContain('screenshot')
    expect(m.rpc).not.toHaveBeenCalled()
  })
  it('says it plainly when there are no credits, or the save fails', async () => {
    m.run.mockResolvedValueOnce({ ok: false, code: 'cap_reached' })
    expect((await popupFrom(await withPicture())).error).toContain('credits')
    m.rpc.mockResolvedValue({ data: null, error: { code: 'PT409' } })
    expect((await popupFrom(await withPicture())).error).toContain(
      'Nothing was saved'
    )
  })
  it('needs something to look at', async () => {
    expect((await popupFrom(new FormData())).error).toContain('Paste a link')
    const form = new FormData()
    form.set('picture', new File(['<svg/>'], 'a.svg'))
    expect((await popupFrom(form)).error).toContain('could not open')
  })
})
