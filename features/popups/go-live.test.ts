import { beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
const mocks = vi.hoisted(() => ({
  context: vi.fn(),
  rpc: vi.fn(),
  others: vi.fn(),
  popup: vi.fn(),
  brand: vi.fn(),
  codes: vi.fn(),
  approved: vi.fn(),
  published: vi.fn(),
  push: vi.fn(),
  record: vi.fn(),
  offline: vi.fn(),
  ensureList: vi.fn(),
  revalidate: vi.fn(),
  preflight: vi.fn(),
  welcome: vi.fn(),
  makeWelcome: vi.fn(),
  turnOn: vi.fn(),
  retire: vi.fn(),
  embed: vi.fn()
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
    chain.maybeSingle = async () => ({
      data: { published_payload: mocks.published() ?? null },
      error: null
    })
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
  approvedCodes: mocks.codes,
  approvedCodesOrNull: mocks.approved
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
  readWelcome: mocks.welcome,
  ensureWelcomeFlow: mocks.makeWelcome,
  turnOnWelcome: mocks.turnOn,
  retireUnusedWelcomeFlows: mocks.retire
}))
vi.mock('./store-embed', () => ({
  ensureStoreEmbed: mocks.embed,
  readStoreEmbed: vi.fn(async () => null)
}))
import {
  choosePopupPhoto,
  goLivePopup,
  makeWelcomeEmail,
  publishBrandPopup,
  setBrandPopupStatus,
  setPopupAudience,
  turnOnWelcomeEmail
} from './actions'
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
  mocks.push.mockResolvedValue({
    state: 'held',
    formId: null,
    note: 'Not in Klaviyo yet.',
    warnings: []
  })
  mocks.preflight.mockResolvedValue({
    image: 'ok',
    logo: 'none',
    fonts: 'none',
    privacy: 'ok'
  })
  mocks.welcome.mockResolvedValue({ state: 'missing' })
  mocks.retire.mockResolvedValue([])
  mocks.embed.mockResolvedValue({
    publicId: 'gs_' + '0'.repeat(32),
    installedSeenAt: '2026-12-15T10:00:00Z',
    installedOrigin: 'https://shop.example.com',
    lastSeenAt: '2026-12-15T10:00:00Z'
  })
})

const go = (extra: Record<string, unknown> = {}) =>
  goLivePopup({ id: popupId, expected: 3, fit: 'ok', ...extra })
const oldId = '00000000-0000-4000-8000-0000000000aa'
const goLiveCall = () =>
  mocks.rpc.mock.calls.find((c) => c[0] === 'go_live_brand_popup')

describe('Go live (POP-AUTO-101, POP-AUTO-102)', () => {
  it('publishes the popup GROS set up to the GROS embed, with nothing left for the owner to fill', async () => {
    expect(await go()).toEqual({
      live: true,
      installed: true,
      message: 'Live.'
    })
    const [, args] = goLiveCall()!
    expect(args).toMatchObject({
      t: tenantId,
      popup: popupId,
      expected: 3,
      replace_ids: [],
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
    // No Klaviyo form: the GROS embed is the live path.
    expect(mocks.push).not.toHaveBeenCalled()
  })

  it('never goes live with another list than the saved one while lists are missing', async () => {
    await go()
    // The saved list is always asked for by its id.
    expect(mocks.brand.mock.calls[0]![3]).toEqual({ listId: 'LstNews' })
    mocks.rpc.mockClear()
    mocks.brand.mockResolvedValue({
      ...brand([{ id: 'LstOther', name: 'Newsletter', optIn: 'double' }]),
      listsPartial: true
    })
    expect((await go()).error).toContain('Choose the Klaviyo list')
    expect(mocks.rpc).not.toHaveBeenCalled()
  })

  it('saves who sees it alone, even while the offer has ended (POP-VISIT-302)', async () => {
    mocks.rpc.mockResolvedValue({ data: 4, error: null })
    mocks.codes.mockResolvedValue({ codes: [], offers: [], newVisitor: null })
    const choose = (hideFrom: unknown, expected = 3) =>
      setPopupAudience({ id: popupId, expected, hideFrom: hideFrom as never })
    expect(await choose(['returning'])).toMatchObject({ revision: 4 })
    const [name, args] = mocks.rpc.mock.calls[0]!
    expect(name).toBe('save_brand_popup')
    expect(args.expected).toBe(3)
    expect(args.content.display.hideFrom).toEqual(['returning'])
    mocks.rpc.mockClear()
    for (const refused of [
      choose(['new', 'returning', 'bought']),
      choose(['everyone']),
      choose(['new'], 2)
    ])
      expect(await refused).toHaveProperty('error')
    expect(mocks.rpc).not.toHaveBeenCalled()
  })

  it('waits for the measured fit before anything else', async () => {
    expect((await goLivePopup({ id: popupId, expected: 3 })).error).toMatch(
      /fits desktop and phone/
    )
    expect(mocks.rpc).not.toHaveBeenCalled()
  })

  it('asks "Replace your current popup?" with the exact popups, before touching anything', async () => {
    mocks.others.mockReturnValue([{ id: oldId, name: 'Spring popup' }])
    expect(await go()).toEqual({
      replace: { ids: [oldId], names: ['Spring popup'] }
    })
    // An answer for another set (the live popups changed) asks again.
    expect(
      await go({ replace: ['00000000-0000-4000-8000-0000000000bb'] })
    ).toEqual({ replace: { ids: [oldId], names: ['Spring popup'] } })
    expect(mocks.rpc).not.toHaveBeenCalled()
    expect(mocks.ensureList).not.toHaveBeenCalled()
  })

  it('with Replace, pauses exactly the popups the owner saw and takes an old Klaviyo form off', async () => {
    mocks.others.mockReturnValue([{ id: oldId, name: 'Spring popup' }])
    mocks.rpc.mockResolvedValue({
      data: { paused: [{ id: oldId, name: 'Spring popup' }] },
      error: null
    })
    mocks.popup.mockImplementation(async (_db, _t, id: string) =>
      id === oldId
        ? { popup: { id: oldId, klaviyo: { formId: 'FORM1', state: 'live' } } }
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
    expect(await go({ replace: [oldId] })).toMatchObject({
      live: true,
      message: 'Live. Your previous popup is paused.'
    })
    expect(goLiveCall()![1]).toMatchObject({ replace_ids: [oldId] })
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
    expect(await go()).toMatchObject({ live: true })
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

  it('when the list cannot be made, asks the owner to pick one of his lists, then uses it', async () => {
    const vip = { id: 'LstVip', name: 'VIP early access', optIn: 'single' }
    mocks.brand.mockResolvedValue(brand([vip]))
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
    const asked = await go()
    expect(asked.error).toMatch(/Choose one of your Klaviyo lists/)
    expect(asked.pickList).toEqual([vip])
    expect(mocks.rpc).not.toHaveBeenCalled()
    mocks.rpc.mockImplementation(async (fn: string) =>
      fn === 'save_brand_popup'
        ? { data: 4, error: null }
        : { data: { paused: [] }, error: null }
    )
    expect(await go({ listId: 'LstVip' })).toMatchObject({ live: true })
    expect(goLiveCall()![1]).toMatchObject({
      payload: { list: { id: 'LstVip' } }
    })
    expect((await go({ listId: 'NotMine' })).error).toMatch(
      /not in your Klaviyo account/
    )
  })

  it('refuses without a code when the style shows a discount', async () => {
    mocks.codes.mockResolvedValue({ codes: [], maxDiscountPercent: 20 })
    const result = await go()
    expect(result.error).toMatch(/approved offer|no longer active/)
    expect(mocks.rpc).not.toHaveBeenCalled()
  })

  it('refuses sample lists, stale pages, staff and bad input before any write', async () => {
    mocks.brand.mockResolvedValue({ ...brand(), listsAreSample: true })
    expect((await go()).error).toMatch(/Connect your Klaviyo account/)
    mocks.brand.mockResolvedValue(brand())
    expect((await go({ expected: 2 })).error).toMatch(
      /changed since you opened it/
    )
    expect((await go({ id: 'nope' })).error).toBeDefined()
    expect((await go({ replace: 'yes' })).error).toBeDefined()
    mocks.context.mockResolvedValue({ tenantId, tenantRole: 'staff' })
    expect((await go()).error).toBe(
      'Only the owner or an admin can change popups.'
    )
    expect(mocks.rpc).not.toHaveBeenCalled()
  })

  it('turns the database’s refusal (the live popups changed) into the Replace question', async () => {
    mocks.rpc.mockResolvedValue({
      data: null,
      error: {
        code: 'PT409',
        message:
          'Another popup is live on your store. Choose Replace to switch to this one.'
      }
    })
    mocks.others
      .mockReturnValueOnce([])
      .mockReturnValue([{ id: oldId, name: 'Spring popup' }])
    expect(await go()).toEqual({
      replace: { ids: [oldId], names: ['Spring popup'] }
    })
    expect(mocks.push).not.toHaveBeenCalled()
  })
})

describe('the automatic checks, the store line and the welcome email (POP-AUTO-102)', () => {
  it('stops for a photo, logo or privacy link that does not load, and says which', async () => {
    mocks.preflight.mockResolvedValue({
      image: 'broken',
      logo: 'ok',
      fonts: 'ok',
      privacy: 'ok'
    })
    expect((await go()).error).toMatch(/photo does not load/)
    mocks.preflight.mockResolvedValue({
      image: 'ok',
      logo: 'ok',
      fonts: 'fallback',
      privacy: 'broken'
    })
    expect((await go()).error).toMatch(/privacy policy link does not open/)
    expect(goLiveCall()).toBeUndefined()
  })

  it('goes live with a brand font that falls back, and asks for the store line when it is not in yet', async () => {
    mocks.preflight.mockResolvedValue({
      image: 'ok',
      logo: 'ok',
      fonts: 'fallback',
      privacy: 'ok'
    })
    mocks.embed.mockResolvedValue({
      publicId: 'gs_' + '0'.repeat(32),
      installedSeenAt: null,
      installedOrigin: null,
      lastSeenAt: null
    })
    expect(await go()).toEqual({
      live: true,
      installed: false,
      message: 'Live. Add the line below to your store so visitors see it.'
    })
    expect(mocks.embed).toHaveBeenCalledWith(expect.anything(), tenantId)
  })

  it('shows the code on screen until GROS’s welcome email for this code is on, and makes nothing in Klaviyo', async () => {
    for (const w of [
      { state: 'missing' },
      { state: 'draft', name: 'GROS · Popup welcome (WELCOME20)', flowId: 'F' },
      { state: 'other', name: 'Welcome series', live: true },
      { state: 'failed', note: 'Klaviyo changes are switched off.' }
    ]) {
      mocks.rpc.mockClear()
      mocks.welcome.mockResolvedValue(w)
      expect(await go()).toMatchObject({ live: true })
      expect(goLiveCall()![1].payload.success).toEqual({ showCode: true })
    }
    expect(mocks.welcome).toHaveBeenCalledWith(
      expect.anything(),
      tenantId,
      'LstNews',
      'WELCOME20'
    )
    expect(mocks.makeWelcome).not.toHaveBeenCalled()
    // GROS's flow for this code is on: "Check your inbox".
    mocks.rpc.mockClear()
    mocks.welcome.mockResolvedValue({
      state: 'live',
      name: 'GROS · Popup welcome (WELCOME20)',
      flowId: 'F'
    })
    await go()
    expect(goLiveCall()![1].payload.success).toEqual({ showCode: false })
  })

  it('makes the welcome email as a draft only on the owner’s click, for the popup’s list and code', async () => {
    mocks.makeWelcome.mockResolvedValue({
      state: 'draft',
      name: 'GROS · Popup welcome (WELCOME20)',
      flowId: 'F'
    })
    expect(await makeWelcomeEmail(popupId)).toEqual({
      message:
        'Your welcome email is in Klaviyo as a draft. Turn it on when you are ready.'
    })
    expect(mocks.makeWelcome).toHaveBeenCalledWith(
      expect.anything(),
      tenantId,
      'LstNews',
      expect.objectContaining({ code: 'WELCOME20', offer: '20% off' })
    )
    mocks.makeWelcome.mockResolvedValue({
      state: 'failed',
      note: 'Klaviyo changes are switched off for this account, so GROS cannot make your welcome email yet. Your popup shows the code on screen.'
    })
    expect((await makeWelcomeEmail(popupId)).error).toMatch(/code on screen/)
  })

  it('lets only the owner turn it on, and switches the live popup to “Check your inbox”', async () => {
    mocks.context.mockResolvedValue({
      kind: 'client',
      tenantId,
      tenantRole: 'admin',
      tenantName: 'Sample Store',
      timezone: 'UTC'
    })
    expect((await turnOnWelcomeEmail(popupId)).error).toMatch(/owner/)
    expect(mocks.turnOn).not.toHaveBeenCalled()
    mocks.context.mockResolvedValue({
      kind: 'client',
      tenantId,
      tenantRole: 'owner',
      tenantName: 'Sample Store',
      timezone: 'UTC'
    })
    mocks.turnOn.mockResolvedValue({ ok: true })
    mocks.popup.mockResolvedValue({
      popup: {
        id: popupId,
        name: 'P',
        status: 'published',
        content,
        revision: 3,
        publishedRevision: 3,
        klaviyo: { formId: null, state: 'none' }
      },
      version: { compiled: game }
    })
    expect(await turnOnWelcomeEmail(popupId)).toEqual({
      message:
        'Your welcome email is on. Your popup now says “Check your inbox”.'
    })
    expect(mocks.turnOn).toHaveBeenCalledWith(
      expect.anything(),
      tenantId,
      'LstNews',
      'WELCOME20',
      []
    )
    expect(goLiveCall()![1]).toMatchObject({
      expected: 3,
      replace_ids: [],
      payload: { success: { showCode: false } }
    })
  })

  it('never switches off the welcome email the live popup still sends: Turn on passes it along', async () => {
    mocks.turnOn.mockResolvedValue({ ok: true })
    mocks.others.mockReturnValue([
      {
        published_payload: {
          list: { id: 'LstNews' },
          reward: { code: 'OLD10' },
          success: { showCode: false }
        }
      },
      {
        published_payload: {
          list: { id: 'LstNews' },
          reward: { code: 'SHOWN5' },
          success: { showCode: true }
        }
      }
    ])
    await turnOnWelcomeEmail(popupId)
    expect(mocks.turnOn.mock.calls[0]![4]).toEqual([
      { list: 'LstNews', code: 'OLD10' }
    ])
  })

  it('after Go live, retires GROS’s welcome emails for other codes and says when one could not be switched off', async () => {
    mocks.retire.mockResolvedValue(['OLD10'])
    const result = await go()
    expect(mocks.retire).toHaveBeenCalledWith(expect.anything(), tenantId, {
      list: 'LstNews',
      code: 'WELCOME20'
    })
    expect(result.message).toMatch(/could not switch off .*OLD10/)
  })

  it('leaves a popup with unpublished changes as it is live, and says to go live again', async () => {
    mocks.turnOn.mockResolvedValue({ ok: true })
    mocks.popup.mockResolvedValue({
      popup: {
        id: popupId,
        name: 'P',
        status: 'published',
        content,
        revision: 4,
        publishedRevision: 3,
        klaviyo: { formId: null, state: 'none' }
      },
      version: { compiled: game }
    })
    expect((await turnOnWelcomeEmail(popupId)).message).toMatch(/Go live again/)
    expect(goLiveCall()).toBeUndefined()
  })
})

describe('turning a paused popup on again', () => {
  const resume = () => setBrandPopupStatus(popupId, 'resume')
  const reward = { codeId: codes[0]!.id, code: codes[0]!.code }
  const status = () =>
    mocks.rpc.mock.calls.filter((c) => c[0] === 'set_brand_popup_status')
  beforeEach(() => mocks.rpc.mockResolvedValue({ data: null, error: null }))

  it('is refused when what it gives can no longer be used', async () => {
    // Ended, above the limit, or not working in the store (SHOPIFY-ACCESS).
    mocks.approved.mockResolvedValue({ codes: [], maxDiscountPercent: 20 })
    for (const payload of [
      { claimsDiscount: true, reward },
      { claimsDiscount: false, groups: { leaving: { reward } } }
    ]) {
      mocks.published.mockReturnValue(payload)
      expect((await resume()).error).toMatch(/does not work in your store/)
    }
    mocks.approved.mockResolvedValue(null)
    expect((await resume()).error).toMatch(/could not be read/)
    expect(status()).toHaveLength(0)
  })

  it('goes on when it still works, or gives nothing', async () => {
    mocks.approved.mockResolvedValue({ codes, maxDiscountPercent: 20 })
    for (const payload of [
      { claimsDiscount: true, reward },
      { claimsDiscount: false, reward: null },
      null
    ]) {
      mocks.published.mockReturnValue(payload)
      expect((await resume()).error).toBeUndefined()
    }
    expect(status()).toHaveLength(3)
  })
})

describe('native Klaviyo forms are off unless the server turns them on', () => {
  it('refuses the old publish path and pushes no form on resume', async () => {
    vi.stubEnv('POPUP_KLAVIYO_FORMS', '')
    expect(
      (await publishBrandPopup({ id: popupId, expected: 3 })).error
    ).toMatch(/Go live/)
    mocks.rpc.mockResolvedValue({ data: null, error: null })
    await setBrandPopupStatus(popupId, 'resume')
    expect(mocks.push).not.toHaveBeenCalled()
    vi.unstubAllEnvs()
  })

  it('with POPUP_KLAVIYO_FORMS=on, Go live also pushes the Klaviyo form (Grey team only)', async () => {
    vi.stubEnv('POPUP_KLAVIYO_FORMS', 'on')
    await go()
    expect(mocks.push).toHaveBeenCalled()
    vi.unstubAllEnvs()
  })
})

describe('Change photo on the Ready screen (POP-IMG-101)', () => {
  const a = 'https://cdn.example.com/a.jpg'
  const bad = 'https://cdn.example.com/bad.jpg'
  const cleanCheck = {
    hasText: false,
    textCoverage: 0,
    type: 'lifestyle' as const,
    hasBadgesOrArrows: false,
    hasWatermark: false,
    focalX: 0.2,
    focalY: 0.6
  }
  beforeEach(() => {
    mocks.brand.mockResolvedValue({
      ...brand(),
      photos: [
        { url: a, kind: 'lifestyle', source: 'site', check: cleanCheck },
        {
          url: bad,
          kind: 'product',
          source: 'catalog',
          check: { ...cleanCheck, hasText: true, textCoverage: 0.4 }
        }
      ]
    })
    mocks.rpc.mockResolvedValue({ data: 4, error: null })
  })
  const saved = () =>
    mocks.rpc.mock.calls.find((c) => c[0] === 'save_brand_popup')?.[1] as
      | {
          expected: number
          content: {
            values: { image: string }
            sources: { image: string }
            imageFocus?: unknown
            imageUnchecked?: unknown
          }
        }
      | undefined

  it('saves a clean library photo with one tap, as the owner’s own choice', async () => {
    expect(
      await choosePopupPhoto({ id: popupId, expected: 3, url: a })
    ).toEqual({ message: 'Photo changed.' })
    expect(saved()).toMatchObject({
      expected: 3,
      content: {
        values: { image: a },
        sources: { image: 'owner' },
        imageFocus: { url: a, x: 20, y: 60 }
      }
    })
    expect(saved()!.content.imageUnchecked).toBeUndefined()
  })

  it('takes a pasted public link, and never a library photo with words', async () => {
    const link = 'https://images.example.com/summer.jpg'
    await choosePopupPhoto({ id: popupId, expected: 3, url: link })
    expect(saved()!.content.values.image).toBe(link)
    mocks.rpc.mockClear()
    expect(
      (await choosePopupPhoto({ id: popupId, expected: 3, url: bad })).error
    ).toMatch(/words or badges/)
    expect(
      (
        await choosePopupPhoto({
          id: popupId,
          expected: 3,
          url: 'http://insecure.example.com/x.jpg'
        })
      ).error
    ).toMatch(/https/)
    expect(saved()).toBeUndefined()
  })

  it('refuses a stale page and staff', async () => {
    expect(
      (await choosePopupPhoto({ id: popupId, expected: 2, url: a })).error
    ).toMatch(/changed since you opened it/)
    mocks.context.mockResolvedValue({
      kind: 'client',
      tenantId,
      tenantRole: 'staff',
      tenantName: 'Sample Store',
      timezone: 'UTC'
    })
    expect(
      (await choosePopupPhoto({ id: popupId, expected: 3, url: a })).error
    ).toMatch(/owner or an admin/)
    expect(saved()).toBeUndefined()
  })
})
