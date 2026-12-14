import { beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
const mocks = vi.hoisted(() => ({ live: vi.fn() }))
vi.mock('./lists', () => ({ liveKlaviyoClient: mocks.live }))
import { KlaviyoError } from '@/lib/providers/klaviyo/client'
import { ensureWelcomeFlow, readWelcome, turnOnWelcome } from './welcome-server'

const tenantId = '00000000-0000-4000-8000-000000000101'
const email = {
  brandName: 'Sample Store',
  code: 'WELCOME20',
  percent: 20,
  primary: '#2f5d46',
  onPrimary: '#ffffff',
  shopUrl: 'https://shop.example.com'
}

/** A database with one welcome-flow row (or none) and recorded RPCs. */
function database(row: Record<string, unknown> | null, claim = true) {
  const rpc = vi.fn(async (fn: string) =>
    fn === 'claim_popup_welcome_flow'
      ? { data: claim, error: null }
      : { data: null, error: null }
  )
  const chain: Record<string, unknown> = {}
  for (const m of ['select', 'eq']) chain[m] = () => chain
  chain.maybeSingle = async () => ({ data: row, error: null })
  return { db: { rpc, from: () => chain } as never, rpc }
}

function client(over: Record<string, unknown> = {}) {
  return {
    get: vi.fn(async (): Promise<unknown> => ({ data: [] })),
    write: vi.fn(async () => ({ data: { type: 'template', id: 'Tpl1' } })),
    createWelcomeFlow: vi.fn(async () => ({
      data: { type: 'flow', id: 'Flw1' }
    })),
    setWelcomeFlowLive: vi.fn(async () => ({})),
    ...over
  }
}

beforeEach(() => vi.clearAllMocks())

describe('the welcome flow in Klaviyo (POP-AUTO-102)', () => {
  it('makes a draft once: the email template, then the list-triggered flow', async () => {
    const c = client()
    mocks.live.mockResolvedValue({ client: c })
    const { db, rpc } = database(null)
    expect(await ensureWelcomeFlow(db, tenantId, 'LstNews', email)).toEqual({
      state: 'draft',
      name: 'GROS · Popup welcome (WELCOME20)',
      flowId: 'Flw1'
    })
    expect(c.write).toHaveBeenCalledWith(
      'POST',
      '/api/templates',
      expect.objectContaining({
        data: expect.objectContaining({
          attributes: expect.objectContaining({ editor_type: 'CODE' })
        })
      }),
      'templates:write'
    )
    expect(c.createWelcomeFlow).toHaveBeenCalledWith({
      listId: 'LstNews',
      templateId: 'Tpl1',
      code: 'WELCOME20',
      percent: 20
    })
    expect(c.setWelcomeFlowLive).not.toHaveBeenCalled()
    expect(rpc).toHaveBeenCalledWith('set_popup_welcome_flow', {
      t: tenantId,
      list: 'LstNews',
      flow: 'Flw1',
      template: 'Tpl1',
      state: 'draft',
      note: ''
    })
  })

  it('makes nothing when the list already has a flow', async () => {
    const c = client({
      get: vi.fn(async () => ({
        data: [
          {
            type: 'flow',
            id: 'Own1',
            attributes: { name: 'Welcome', status: 'live', archived: false }
          }
        ]
      }))
    })
    mocks.live.mockResolvedValue({ client: c })
    const { db } = database(null)
    expect(await ensureWelcomeFlow(db, tenantId, 'LstNews', email)).toEqual({
      state: 'live',
      name: 'Welcome',
      ours: false
    })
    expect(c.write).not.toHaveBeenCalled()
    expect(c.createWelcomeFlow).not.toHaveBeenCalled()
  })

  it('never makes a second one while another Go live is making it', async () => {
    const c = client()
    mocks.live.mockResolvedValue({ client: c })
    const { db } = database(null, false)
    await ensureWelcomeFlow(db, tenantId, 'LstNews', email)
    expect(c.createWelcomeFlow).not.toHaveBeenCalled()
  })

  it('records a failure in plain words (the write lock)', async () => {
    const c = client({
      write: vi.fn(async () => {
        throw new KlaviyoError('write_locked', { endpoint: '/api/templates' })
      })
    })
    mocks.live.mockResolvedValue({ client: c })
    const { db, rpc } = database(null)
    const state = await ensureWelcomeFlow(db, tenantId, 'LstNews', email)
    expect(state).toMatchObject({ state: 'failed' })
    expect(state.state === 'failed' && state.note).toMatch(/switched off/)
    expect(rpc).toHaveBeenCalledWith(
      'set_popup_welcome_flow',
      expect.objectContaining({ state: 'failed' })
    )
  })

  it('reads GROS’s own draft and says Klaviyo is not live in sample mode', async () => {
    const { db } = database({
      flow_id: 'Flw1',
      state: 'draft',
      note: '',
      code: 'WELCOME20'
    })
    expect(await readWelcome(db, tenantId, 'LstNews')).toEqual({
      state: 'draft',
      name: 'GROS · Popup welcome (WELCOME20)',
      flowId: 'Flw1'
    })
    mocks.live.mockResolvedValue({
      error: 'Klaviyo is not switched on for live reading.'
    })
    expect(await readWelcome(database(null).db, tenantId, 'LstNews')).toEqual({
      state: 'unknown',
      note: 'Klaviyo is not switched on for live reading.'
    })
  })

  it('turns on only GROS’s own draft, and only once Klaviyo confirms it', async () => {
    const c = client({
      get: vi.fn(async () => ({ data: { attributes: { status: 'live' } } }))
    })
    mocks.live.mockResolvedValue({ client: c })
    const own = database({
      flow_id: 'Flw1',
      state: 'draft',
      note: '',
      code: 'WELCOME20'
    })
    expect(await turnOnWelcome(own.db, tenantId, 'LstNews')).toEqual({
      ok: true
    })
    expect(c.setWelcomeFlowLive).toHaveBeenCalledWith('Flw1')
    expect(own.rpc).toHaveBeenCalledWith(
      'set_popup_welcome_flow',
      expect.objectContaining({ state: 'live', flow: 'Flw1' })
    )
    // The store's own flow, or nothing of GROS's: no Klaviyo call at all.
    c.setWelcomeFlowLive.mockClear()
    expect(
      await turnOnWelcome(database(null).db, tenantId, 'LstNews')
    ).toHaveProperty('error')
    expect(c.setWelcomeFlowLive).not.toHaveBeenCalled()
    // Not confirmed live: says so.
    c.get.mockResolvedValue({ data: { attributes: { status: 'draft' } } })
    expect(
      await turnOnWelcome(
        database({ flow_id: 'Flw1', state: 'draft', note: '', code: 'X12' }).db,
        tenantId,
        'LstNews'
      )
    ).toEqual({
      error:
        'Klaviyo has not confirmed the welcome email is on. Check it in Klaviyo.'
    })
  })
})
