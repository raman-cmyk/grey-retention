import { beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
const mocks = vi.hoisted(() => ({ live: vi.fn() }))
vi.mock('./lists', () => ({ liveKlaviyoClient: mocks.live }))
import {
  pushPopupForm,
  takePopupFormOffline,
  updateFromSnapshot
} from './klaviyo-forms'
import { compileTemplate } from './compile'
import { parseContent } from './content'
import { klaviyoFormDefinition, type FormSource } from './klaviyo-form'

const source: FormSource = {
  name: 'Newsletter',
  brandName: 'Meadow',
  template: compileTemplate({ html: '<h2>Hello</h2>', css: '' }).compiled,
  content: parseContent({
    list: { id: 'REAL1', name: 'Newsletter', optIn: 'single' },
    origins: ['https://shop.example']
  }).content,
  reward: null
}
const db = {} as Parameters<typeof pushPopupForm>[0]
const tenant = '00000000-0000-4000-8000-000000000010'
beforeEach(() => vi.clearAllMocks())
describe('Klaviyo form reconciliation', () => {
  it('preserves live versions and draft version identity on a full-definition update', () => {
    const live = {
      id: 1,
      status: 'live',
      steps: [{ id: 'L1' }],
      name: 'Do not change'
    }
    const body = updateFromSnapshot('F1', klaviyoFormDefinition(source), {
      data: {
        attributes: {
          definition: {
            versions: [
              live,
              {
                id: 2,
                status: 'draft',
                channel: 'WEB',
                ab_test: false,
                steps: []
              }
            ]
          }
        }
      }
    })
    expect(body.data.attributes.definition.versions[0]).toBe(live)
    expect(body.data.attributes.definition.versions[1]).toMatchObject({
      id: 2,
      status: 'draft',
      channel: 'WEB'
    })
  })
  it('blocks live-only and A/B forms instead of replacing their live definitions', () => {
    expect(() =>
      updateFromSnapshot('F1', klaviyoFormDefinition(source), {
        data: {
          attributes: { definition: { versions: [{ id: 1, status: 'live' }] } }
        }
      })
    ).toThrow()
    expect(() =>
      updateFromSnapshot('F1', klaviyoFormDefinition(source), {
        data: { attributes: { ab_test: true } }
      })
    ).toThrow()
  })
  it('retains a created form ID if publishing fails, allowing the next attempt to find it', async () => {
    const write = vi
      .fn()
      .mockResolvedValueOnce({ data: { id: 'F1' } })
      .mockRejectedValueOnce(new Error('timeout'))
    mocks.live.mockResolvedValue({ client: { write } })
    expect(await pushPopupForm(db, tenant, source, null)).toMatchObject({
      formId: 'F1',
      state: 'failed'
    })
  })
  it('requires a provider status read before reporting live or off', async () => {
    const write = vi.fn().mockResolvedValue({ data: { id: 'F1' } })
    const get = vi
      .fn()
      .mockResolvedValue({ data: { attributes: { status: 'draft' } } })
    mocks.live.mockResolvedValue({ client: { write, get } })
    expect(await pushPopupForm(db, tenant, source, null)).toMatchObject({
      formId: 'F1',
      state: 'held'
    })
    get.mockResolvedValue({ data: { attributes: { status: 'live' } } })
    expect(await pushPopupForm(db, tenant, source, null)).toMatchObject({
      formId: 'F1',
      state: 'live'
    })
    expect(await takePopupFormOffline(db, tenant, 'F1')).toMatchObject({
      state: 'held'
    })
    get.mockResolvedValue({ data: { attributes: { status: 'draft' } } })
    expect(await takePopupFormOffline(db, tenant, 'F1')).toMatchObject({
      state: 'off'
    })
  })
})
