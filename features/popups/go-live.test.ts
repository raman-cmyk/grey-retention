import { beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
const mocks = vi.hoisted(() => ({
  context: vi.fn(),
  rpc: vi.fn(),
  others: vi.fn(),
  popup: vi.fn(),
  brand: vi.fn(),
  codes: vi.fn(),
  push: vi.fn(),
  record: vi.fn(),
  offline: vi.fn(),
  ensureList: vi.fn(),
  preflight: vi.fn(),
  welcome: vi.fn(),
  turnOn: vi.fn(),
  embed: vi.fn(),
  revalidate: vi.fn()
}))
vi.mock('@/features/auth/application/request-context', () => ({
  requireRequestContext: mocks.context
}))
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => {
    const chain: Record<string, unknown> = {}
    for (const m of ['select', 'eq', 'neq', 'limit', 'order', 'in'])
      chain[m] = () => chain
    chain.then = (resolve: (v: unknown) => unknown) =>
      resolve({ data: mocks.others(), error: null })
    return { rpc: mocks.rpc, from: () => chain }
  }
}))
vi.mock('@/lib/env/server', () => ({
  getServerEnvironment: () => ({ AUTH_MODE: 'supabase' })
}))
vi.mock('next/cache', () => ({ revalidatePath: mocks.revalidate }))
vi.mock('next/navigation', () => ({ redirect: vi.fn() }))
vi.mock('./data', async (original) => ({
  ...(await original<typeof import('./data')>()),
  readBrandPopup: mocks.popup,
  readBrandInputs: mocks.brand,
  approvedCodes: mocks.codes
}))
vi.mock('./klaviyo-forms', () => ({
  klaviyoFormsOn: () => process.env.POPUP_KLAVIYO_FORMS === 'on',
  pushPopupForm: mocks.push,
  recordFormSync: mocks.record,
  takePopupFormOffline: mocks.offline
}))
vi.mock('./go-live-server', () => ({ ensureSignupList: mocks.ensureList }))
vi.mock('./preflight-server', () => ({ preflight: mocks.preflight }))
vi.mock('./welcome-server', () => ({
  ensureWelcomeFlow: mocks.welcome,
  turnOnWelcome: mocks.turnOn
}))
vi.mock('./store-embed', () => ({
  ensureStoreEmbed: mocks.embed,
  readStoreEmbed: vi.fn(async () => null)
}))
import { goLivePopup, publishBrandPopup } from './actions'
import { generateContent } from './brand-values'
import { compileTemplate, suggestSchema } from './compile'
import { nineCardCss, nineCardHtml } from './samples/nine-card'

const tenantId = '00000000-0000-4000-8000-000000000101'
const popupId = '00000000-0000-4000-8000-000000000011'
const first = compileTemplate({ html: nineCardHtml, css: nineCardCss })
const game = compileTemplate({
  html: nineCardHtml,
  css: nineCardCss,
  schema: suggestSchema(first.compiled)
}).compiled
const codes = [
  {
    id: '00000000-0000-4000-8000-00000000c020',
    code: 'WELCOME20',
    percent: 20,
    expiresAt: null
  }
]
const brand = (
  lists = [{ id: 'LstNews', name: 'Newsletter', optIn: 'double' }]
) => ({
  brandName: 'Sample Store',
  domain: 'shop.example.com',
  privacyUrl: 'https://shop.example.com/policies/privacy-policy',
  logo: null,
  colors: ['#2f5d46'],
  fonts: [],
  photos: [],
  codes,
  maxDiscountPercent: 20,
  lists,
  listsAreSample: false,
  listsError: null
})
const content = generateContent(game, brand() as never, {
  codeChoice: 'best'
}).content

beforeEach(() => {
  vi.clearAllMocks()
  mocks.context.mockResolvedValue({
    kind: 'client',
    tenantId,
    tenantRole: 'owner',
    tenantName: 'Sample Store',
    timezone: 'UTC'
  })
  mocks.popup.mockResolvedValue({
    popup: {
      id: popupId,
      name: 'Sample Store · Card game · Dec 2026',
      status: 'draft',
      content,
      revision: 3,
      klaviyo: { formId: null, state: 'none', note: null, syncedAt: null }
    },
    version: { compiled: game },
    template: null
  })
  mocks.brand.mockResolvedValue(brand())
  mocks.codes.mockResolvedValue({ codes, maxDiscountPercent: 20 })
  mocks.others.mockReturnValue([])
  mocks.rpc.mockResolvedValue({ data: { paused: [] }, error: null })
  mocks.preflight.mockResolvedValue({
    image: 'ok',
    logo: 'none',
    fonts: 'none',
    privacy: 'ok'
  })
  mocks.welcome.mockResolvedValue({
    state: 'draft',
    name: 'GROS · Popup welcome (WELCOME20)',
    flowId: 'Flw1'
  })
  mocks.embed.mockResolvedValue({
    publicId: 'gs_' + '0'.repeat(32),
    installedSeenAt: null,
    installedOrigin: null,
    lastSeenAt: null
  })
  mocks.push.mockResolvedValue({
    state: 'held',
    formId: null,
    note: 'Not in Klaviyo yet.',
    warnings: []
  })
})

const goLiveCall = () =>
  mocks.rpc.mock.calls.find((c) => c[0] === 'go_live_brand_popup')

describe('Go live (POP-AUTO-101, POP-AUTO-102)', () => {
  it('publishes the popup GROS set up, with nothing left for the owner to fill', async () => {
    expect(await goLivePopup({ id: popupId, expected: 3 })).toEqual({
      live: true,
      installed: false,
      message: 'Live. Add the line below to your store so visitors see it.'
    })
    // The GROS embed is the only live path: no Klaviyo form is pushed.
    expect(mocks.push).not.toHaveBeenCalled()
    // The code goes by email: the welcome flow is made (as a draft) first.
    expect(mocks.welcome).toHaveBeenCalledWith(
      expect.anything(),
      tenantId,
      'LstNews',
      expect.objectContaining({ code: 'WELCOME20', percent: 20 })
    )
    expect(mocks.embed).toHaveBeenCalledWith(expect.anything(), tenantId)
    const [, args] = goLiveCall()!
    expect(args).toMatchObject({
      t: tenantId,
      popup: popupId,
      expected: 3,
      replace_live: false,
      payload: {
        origins: ['https://shop.example.com'],
        list: { id: 'LstNews' },
        reward: { code: 'WELCOME20', percent: 20 },
        claimsDiscount: true
      }
    })
    // Nothing changed, so nothing was saved first.
    expect(mocks.rpc).not.toHaveBeenCalledWith(
      'save_brand_popup',
      expect.anything()
    )
  })

  it('asks "Replace your current popup?" before touching anything', async () => {
    mocks.others.mockReturnValue([{ id: 'old', name: 'Spring popup' }])
    expect(await goLivePopup({ id: popupId, expected: 3 })).toEqual({
      replace: { name: 'Spring popup' }
    })
    expect(mocks.rpc).not.toHaveBeenCalled()
    expect(mocks.ensureList).not.toHaveBeenCalled()
  })

  it('with Replace, pauses the old popup in the same command and takes its Klaviyo form off', async () => {
    mocks.others.mockReturnValue([{ id: 'old', name: 'Spring popup' }])
    mocks.rpc.mockResolvedValue({
      data: { paused: [{ id: 'old', name: 'Spring popup' }] },
      error: null
    })
    mocks.popup.mockImplementation(async (_db, _t, id: string) =>
      id === 'old'
        ? {
            popup: {
              id: 'old',
              klaviyo: { formId: 'FORM1', state: 'live' }
            }
          }
        : {
            popup: {
              id: popupId,
              name: 'New',
              status: 'draft',
              content,
              revision: 3,
              klaviyo: { formId: null, state: 'none' }
            },
            version: { compiled: game }
          }
    )
    mocks.offline.mockResolvedValue({ state: 'off', formId: 'FORM1', note: '' })
    expect(
      await goLivePopup({ id: popupId, expected: 3, replace: true })
    ).toMatchObject({
      live: true,
      message: 'Live. Your previous popup is paused.'
    })
    expect(goLiveCall()![1]).toMatchObject({ replace_live: true })
    expect(mocks.offline).toHaveBeenCalledWith(
      expect.anything(),
      tenantId,
      'FORM1'
    )
  })

  it('makes a "Popup sign-ups" list when the store has no sign-up list, then saves and goes live', async () => {
    mocks.brand.mockResolvedValue(
      brand([{ id: 'LstVip', name: 'VIP early access', optIn: 'single' }])
    )
    mocks.popup.mockResolvedValue({
      popup: {
        id: popupId,
        name: 'P',
        status: 'draft',
        content: { ...content, list: null },
        revision: 3,
        klaviyo: { formId: null, state: 'none' }
      },
      version: { compiled: game }
    })
    mocks.ensureList.mockResolvedValue({
      list: { id: 'LstMade', name: 'Popup sign-ups', optIn: 'unknown' }
    })
    mocks.rpc.mockImplementation(async (fn: string) =>
      fn === 'save_brand_popup'
        ? { data: 4, error: null }
        : { data: { paused: [] }, error: null }
    )
    expect(await goLivePopup({ id: popupId, expected: 3 })).toMatchObject({
      live: true
    })
    expect(mocks.rpc).toHaveBeenCalledWith(
      'save_brand_popup',
      expect.objectContaining({
        expected: 3,
        content: expect.objectContaining({
          list: { id: 'LstMade', name: 'Popup sign-ups', optIn: 'unknown' }
        })
      })
    )
    expect(goLiveCall()![1]).toMatchObject({
      expected: 4,
      payload: { list: { id: 'LstMade' } }
    })
  })

  it('says plainly why the list could not be made, and publishes nothing', async () => {
    mocks.brand.mockResolvedValue(brand([]))
    mocks.popup.mockResolvedValue({
      popup: {
        id: popupId,
        name: 'P',
        status: 'draft',
        content: { ...content, list: null },
        revision: 3,
        klaviyo: { formId: null, state: 'none' }
      },
      version: { compiled: game }
    })
    mocks.ensureList.mockResolvedValue({
      error:
        'GROS cannot make your sign-up list yet: Klaviyo changes are switched off for this account.'
    })
    expect(await goLivePopup({ id: popupId, expected: 3 })).toEqual({
      error:
        'GROS cannot make your sign-up list yet: Klaviyo changes are switched off for this account.'
    })
    expect(mocks.rpc).not.toHaveBeenCalled()
  })

  it('stops for a photo, logo or privacy link that does not load, and says which', async () => {
    mocks.preflight.mockResolvedValue({
      image: 'broken',
      logo: 'ok',
      fonts: 'ok',
      privacy: 'ok'
    })
    expect((await goLivePopup({ id: popupId, expected: 3 })).error).toMatch(
      /photo does not load/
    )
    mocks.preflight.mockResolvedValue({
      image: 'ok',
      logo: 'ok',
      fonts: 'fallback',
      privacy: 'broken'
    })
    expect((await goLivePopup({ id: popupId, expected: 3 })).error).toMatch(
      /privacy policy link does not open/
    )
    expect(goLiveCall()).toBeUndefined()
  })

  it('goes live with a brand font that falls back, and reports an existing install', async () => {
    mocks.preflight.mockResolvedValue({
      image: 'ok',
      logo: 'ok',
      fonts: 'fallback',
      privacy: 'ok'
    })
    mocks.embed.mockResolvedValue({
      publicId: 'gs_' + '0'.repeat(32),
      installedSeenAt: '2026-12-15T10:00:00Z',
      installedOrigin: 'https://shop.example.com',
      lastSeenAt: '2026-12-15T10:00:00Z'
    })
    expect(await goLivePopup({ id: popupId, expected: 3 })).toEqual({
      live: true,
      installed: true,
      message: 'Live.'
    })
  })

  it('does not go live when the welcome email cannot be made, and offers the on-screen code', async () => {
    mocks.welcome.mockResolvedValue({
      state: 'failed',
      note: 'GROS cannot make your welcome email yet: Klaviyo changes are switched off for this account.'
    })
    const result = await goLivePopup({ id: popupId, expected: 3 })
    expect(result.error).toMatch(/switched off/)
    expect(result.error).toMatch(/show the code on screen/)
    expect(goLiveCall()).toBeUndefined()
  })

  it('makes no welcome email when the popup shows the code on screen', async () => {
    mocks.popup.mockResolvedValue({
      popup: {
        id: popupId,
        name: 'P',
        status: 'draft',
        content: { ...content, success: { showCode: true } },
        revision: 3,
        klaviyo: { formId: null, state: 'none' }
      },
      version: { compiled: game }
    })
    expect(await goLivePopup({ id: popupId, expected: 3 })).toMatchObject({
      live: true
    })
    expect(mocks.welcome).not.toHaveBeenCalled()
  })

  it('refuses without a code when the style shows a discount', async () => {
    mocks.codes.mockResolvedValue({ codes: [], maxDiscountPercent: 20 })
    const result = await goLivePopup({ id: popupId, expected: 3 })
    expect(result.error).toMatch(/approved offer|no longer active/)
    expect(mocks.rpc).not.toHaveBeenCalled()
  })

  it('refuses sample lists, stale pages, staff and bad input before any write', async () => {
    mocks.brand.mockResolvedValue({ ...brand(), listsAreSample: true })
    expect((await goLivePopup({ id: popupId, expected: 3 })).error).toMatch(
      /Connect your Klaviyo account/
    )
    mocks.brand.mockResolvedValue(brand())
    expect((await goLivePopup({ id: popupId, expected: 2 })).error).toMatch(
      /changed since you opened it/
    )
    expect((await goLivePopup({ id: 'nope', expected: 3 })).error).toBeDefined()
    expect(
      (
        await goLivePopup({
          id: popupId,
          expected: 3,
          replace: 'yes' as unknown as boolean
        })
      ).error
    ).toBeDefined()
    mocks.context.mockResolvedValue({ tenantId, tenantRole: 'staff' })
    expect((await goLivePopup({ id: popupId, expected: 3 })).error).toBe(
      'Only the owner or an admin can change popups.'
    )
    expect(mocks.rpc).not.toHaveBeenCalled()
  })

  it('turns the database’s one-live-popup refusal into the Replace question', async () => {
    mocks.rpc.mockResolvedValue({
      data: null,
      error: {
        code: 'PT409',
        message:
          'Another popup is live on your store. Choose Replace to switch to this one.'
      }
    })
    expect(await goLivePopup({ id: popupId, expected: 3 })).toEqual({
      replace: { name: 'your current popup' }
    })
    expect(mocks.push).not.toHaveBeenCalled()
  })
})

describe('native Klaviyo forms leave the owner flow (owner decision 1)', () => {
  it('refuses the old publish path unless the server sets POPUP_KLAVIYO_FORMS=on', async () => {
    vi.stubEnv('POPUP_KLAVIYO_FORMS', '')
    expect(
      (await publishBrandPopup({ id: popupId, expected: 3 })).error
    ).toMatch(/Go live/)
    expect(mocks.rpc).not.toHaveBeenCalled()
    expect(mocks.push).not.toHaveBeenCalled()
    vi.unstubAllEnvs()
  })
})
