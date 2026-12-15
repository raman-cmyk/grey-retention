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
import { goLivePopup, publishBrandPopup, setBrandPopupStatus } from './actions'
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
})

const go = (extra: Record<string, unknown> = {}) =>
  goLivePopup({ id: popupId, expected: 3, fit: 'ok', ...extra })
const oldId = '00000000-0000-4000-8000-0000000000aa'
const goLiveCall = () =>
  mocks.rpc.mock.calls.find((c) => c[0] === 'go_live_brand_popup')

describe('Go live (POP-AUTO-101)', () => {
  it('publishes the popup GROS set up to the GROS embed, with nothing left for the owner to fill', async () => {
    expect(await go()).toEqual({ live: true, message: 'Live.' })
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
