import { beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
const mocks = vi.hoisted(() => ({
  context: vi.fn(),
  rpc: vi.fn(),
  popup: vi.fn(),
  codes: vi.fn(),
  tests: vi.fn(),
  live: vi.fn(),
  redirect: vi.fn()
}))
vi.mock('@/features/auth/application/request-context', () => ({
  requireRequestContext: mocks.context
}))
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({ rpc: mocks.rpc })
}))
vi.mock('@/lib/env/server', () => ({
  getServerEnvironment: () => ({ AUTH_MODE: 'supabase' })
}))
vi.mock('@/lib/logger', () => ({ logger: { warn: vi.fn(), info: vi.fn() } }))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('next/navigation', () => ({ redirect: mocks.redirect }))
vi.mock('../data', async (original) => ({
  ...(await original<typeof import('../data')>()),
  readBrandPopup: mocks.popup,
  approvedCodes: mocks.codes,
  readPopupTests: mocks.tests,
  readBrandInputs: async () => ({ brandName: 'Sample Store' })
}))
vi.mock('./read', () => ({ readLivePayload: mocks.live }))
import { generateContent } from '../brand-values'
import { publishPayload } from '../build'
import { compileTemplate, suggestSchema } from '../compile'
import { nineCardCss, nineCardHtml } from '../samples/nine-card'
import { startOfferTest, stopOfferTest, takeTestedOffer } from './actions'

const first = compileTemplate({ html: nineCardHtml, css: nineCardCss })
const compiled = compileTemplate({
  html: nineCardHtml,
  css: nineCardCss,
  schema: suggestSchema(first.compiled)
}).compiled
const ten = {
  id: '00000000-0000-4000-8000-00000000c010',
  code: 'WELCOME10',
  percent: 10
}
const fifteen = {
  id: '00000000-0000-4000-8000-00000000c015',
  code: 'SAVE15',
  percent: 15
}
const content = {
  ...generateContent(
    compiled,
    {
      brandName: 'Sample Store',
      domain: 'shop.example.com',
      logo: null,
      colors: ['#2f5d46'],
      fonts: [],
      photos: [],
      codes: [ten],
      maxDiscountPercent: 20,
      lists: []
    },
    { codeChoice: 'best' }
  ).content,
  origins: ['https://shop.example.com']
}
const live = publishPayload(compiled, content, 'Sample Store')
const popupId = '00000000-0000-4000-8000-000000000011'
const testId = '00000000-0000-4000-8000-0000000000aa'
const popup = (extra = {}) => ({
  popup: {
    id: popupId,
    name: 'Card game',
    status: 'published',
    revision: 4,
    publishedRevision: 4,
    klaviyo: { formId: null, state: 'none' },
    content,
    ...extra
  },
  version: { compiled }
})
const call = (fn: string) => mocks.rpc.mock.calls.find((c) => c[0] === fn)?.[1]

beforeEach(() => {
  vi.clearAllMocks()
  mocks.context.mockResolvedValue({ tenantId: 't1', tenantRole: 'owner' })
  mocks.rpc.mockResolvedValue({ data: testId, error: null })
  mocks.popup.mockResolvedValue(popup())
  mocks.codes.mockResolvedValue({
    codes: [ten, fifteen],
    offers: [],
    maxDiscountPercent: 20
  })
  mocks.live.mockResolvedValue(live)
})

describe('starting a test of two offers', () => {
  const start = (offerId = fifteen.id) => startOfferTest({ popupId, offerId })

  it('sends the same popup with the second offer, and keeps when it opens', async () => {
    expect(await start()).toEqual({})
    const args = call('start_popup_offer_test')
    expect(args.base_revision).toBe(4)
    expect(args.challenger.markup).toContain('15%')
    expect(args.challenger.markup).not.toContain('10%')
    expect(args.challenger.display).toEqual(live.display)
    // The codes stay on the server's side of the test.
    expect(JSON.stringify(args.challenger)).not.toMatch(/SAVE15|WELCOME10/)
    expect(args.offers.a.reward).toEqual(live.reward)
    expect(args.offers.b.reward).toMatchObject({ code: 'SAVE15', percent: 15 })
  })

  it('refuses staff, an unpublished change and an offer that cannot be given', async () => {
    mocks.context.mockResolvedValue({ tenantId: 't1', tenantRole: 'staff' })
    expect((await start()).error).toMatch(/owner or an admin/)
    mocks.context.mockResolvedValue({ tenantId: 't1', tenantRole: 'admin' })
    expect((await start(testId)).error).toMatch(/can no longer be used/)
    mocks.popup.mockResolvedValue(popup({ revision: 5 }))
    expect((await start()).error).toMatch(/not live yet/)
    mocks.popup.mockResolvedValue(
      popup({ klaviyo: { formId: 'F1', state: 'live' } })
    )
    expect((await start()).error).toMatch(/Klaviyo shows this popup/)
    expect(mocks.rpc).not.toHaveBeenCalled()
  })

  it('refuses when his own words still name the first offer', async () => {
    mocks.popup.mockResolvedValue(
      popup({
        content: {
          ...content,
          questions: [
            {
              id: 'q1',
              text: 'What would you use your 10% on?',
              options: ['Tea', 'Cups']
            }
          ]
        }
      })
    )
    const answer = await start()
    expect(answer.error).toMatch(/still says “10% off”/)
    expect(mocks.rpc).not.toHaveBeenCalled()
  })

  it('says it plainly when the popup changed meanwhile', async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { code: 'PT409' } })
    expect((await start()).error).toMatch(/changed, or a test is already/)
  })
})

describe('after a test', () => {
  it('stops one', async () => {
    expect(await stopOfferTest(popupId)).toEqual({})
    expect(call('stop_popup_offer_test')).toEqual({ t: 't1', popup: popupId })
  })

  it('puts the second offer in the popup only as a saved change, then opens the check', async () => {
    mocks.tests.mockResolvedValue(
      new Map([
        [
          popupId,
          {
            history: [
              {
                id: testId,
                offers: { b: { reward: { codeId: fifteen.id } } }
              }
            ]
          }
        ]
      ])
    )
    await takeTestedOffer({ popupId, testId })
    const args = call('save_brand_popup')
    expect(args.expected).toBe(4)
    expect(args.content.offer).toMatchObject({ codeId: fifteen.id })
    expect(mocks.redirect).toHaveBeenCalledWith(`/popups/${popupId}/ready`)
    mocks.codes.mockResolvedValue({ codes: [ten], offers: [] })
    expect((await takeTestedOffer({ popupId, testId })).error).toMatch(
      /cannot be used/
    )
  })
})
