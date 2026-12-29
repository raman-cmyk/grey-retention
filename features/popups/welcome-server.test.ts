import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
const mocks = vi.hoisted(() => ({
  live: vi.fn(),
  serviceRpc: vi.fn<
    (
      fn: string,
      args: unknown
    ) => Promise<{ data: unknown; error: { code?: string } | null }>
  >(async () => ({ data: true, error: null }))
}))
vi.mock('./lists', () => ({ liveKlaviyoClient: mocks.live }))
vi.mock('@/lib/supabase/service', () => ({
  createServiceClient: () => ({ rpc: mocks.serviceRpc })
}))
import { KlaviyoError } from '@/lib/providers/klaviyo/client'
import {
  checkWelcomeFlow,
  ensureWelcomeFlow,
  forgetWelcomeReads,
  readWelcome,
  retireUnusedWelcomeFlows,
  turnOnWelcome
} from './welcome-server'

const tenantId = '00000000-0000-4000-8000-000000000101'
const email = {
  brandName: 'Sample Store',
  code: 'WELCOME20',
  offer: '20% off',
  primary: '#2f5d46',
  onPrimary: '#ffffff',
  shopUrl: 'https://shop.example.com'
}
const ours = 'GROS · Popup welcome (WELCOME20)'

type Row = {
  code: string
  flow_id: string | null
  template_id?: string | null
  state: string
  note?: string
}

/** A database with GROS's welcome rows for the list, and recorded RPCs. */
function database(rows: Row[] = [], claim: string | null = 'tok-1') {
  const rpc = vi.fn(async (fn: string) =>
    fn === 'claim_popup_welcome_flow'
      ? { data: claim, error: null }
      : { data: null, error: null }
  )
  const chain: Record<string, unknown> = {}
  for (const m of ['select', 'eq', 'order', 'in']) chain[m] = () => chain
  chain.limit = async () => ({ data: rows, error: null })
  return { db: { rpc, from: () => chain } as never, rpc }
}

const flows = (...f: { id: string; name: string; status: string }[]) => ({
  data: f.map((x) => ({
    type: 'flow',
    id: x.id,
    attributes: { name: x.name, status: x.status, archived: false }
  }))
})

function client(over: Record<string, unknown> = {}) {
  return {
    get: vi.fn(async (path: string): Promise<unknown> => {
      if (path.startsWith('/api/accounts'))
        return {
          data: [
            {
              attributes: {
                contact_information: {
                  default_sender_email: 'hello@shop.example.com',
                  default_sender_name: 'Sample Store'
                }
              }
            }
          ]
        }
      return { data: [] }
    }),
    write: vi.fn(async () => ({ data: { type: 'template', id: 'Tpl1' } })),
    createWelcomeFlow: vi.fn(async () => ({
      data: { type: 'flow', id: 'Flw1' }
    })),
    setWelcomeFlowStatus: vi.fn(async () => ({})),
    ...over
  }
}

afterEach(() => vi.unstubAllEnvs())
beforeEach(() => {
  vi.stubEnv('KLAVIYO_WRITE_LOCK', 'unlocked')
  vi.clearAllMocks()
  forgetWelcomeReads()
  mocks.serviceRpc.mockResolvedValue({ data: true, error: null })
})

describe('the welcome flow in Klaviyo (POP-AUTO-102)', () => {
  it('makes nothing, no template either, unless the lock is open for all (FLOW-125)', async () => {
    for (const lock of ['', 'only:pk_ABCDE:WXYZ']) {
      vi.stubEnv('KLAVIYO_WRITE_LOCK', lock)
      const c = client()
      mocks.live.mockResolvedValue({ client: c })
      const result = await ensureWelcomeFlow(
        database().db,
        tenantId,
        'LstNews',
        email
      )
      expect(result.state).toBe('failed')
      expect(c.write).not.toHaveBeenCalled()
      expect(c.createWelcomeFlow).not.toHaveBeenCalled()
    }
  })

  it('makes a draft once, on the owner’s click: template, then flow, with the account’s sender', async () => {
    const c = client()
    mocks.live.mockResolvedValue({ client: c })
    const { db, rpc } = database()
    expect(await ensureWelcomeFlow(db, tenantId, 'LstNews', email)).toEqual({
      state: 'draft',
      name: ours,
      flowId: 'Flw1'
    })
    expect(rpc).toHaveBeenCalledWith('claim_popup_welcome_flow', {
      t: tenantId,
      list: 'LstNews',
      code: 'WELCOME20'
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
      offer: '20% off',
      fromEmail: 'hello@shop.example.com',
      fromLabel: 'Sample Store'
    })
    expect(c.setWelcomeFlowStatus).not.toHaveBeenCalled()
    // Recorded by the server (service role) with the claim's token.
    expect(mocks.serviceRpc).toHaveBeenCalledWith('finish_popup_welcome_flow', {
      t: tenantId,
      list: 'LstNews',
      code: 'WELCOME20',
      token: 'tok-1',
      flow: 'Flw1',
      template: 'Tpl1',
      state: 'draft',
      note: ''
    })
  })

  it('makes nothing while the list has a live flow of the store’s own', async () => {
    const c = client({
      get: vi.fn(async () =>
        flows({ id: 'Own1', name: 'Welcome', status: 'live' })
      )
    })
    mocks.live.mockResolvedValue({ client: c })
    expect(
      await ensureWelcomeFlow(database().db, tenantId, 'LstNews', email)
    ).toEqual({ state: 'other', name: 'Welcome', live: true })
    expect(c.write).not.toHaveBeenCalled()
    expect(c.createWelcomeFlow).not.toHaveBeenCalled()
  })

  it('never makes a second one while another click is making it', async () => {
    const c = client()
    mocks.live.mockResolvedValue({ client: c })
    expect(
      await ensureWelcomeFlow(database([], null).db, tenantId, 'LstNews', email)
    ).toEqual({ state: 'creating' })
    expect(c.write).not.toHaveBeenCalled()
    expect(c.createWelcomeFlow).not.toHaveBeenCalled()
  })

  it('after a failure, adopts the flow GROS already made and reuses its template', async () => {
    const adopted = client({
      get: vi.fn(async () => flows({ id: 'Flw9', name: ours, status: 'draft' }))
    })
    mocks.live.mockResolvedValue({ client: adopted })
    const failed: Row = {
      code: 'WELCOME20',
      flow_id: null,
      template_id: 'Tpl7',
      state: 'failed',
      note: 'Klaviyo did not answer.'
    }
    expect(
      await ensureWelcomeFlow(database([failed]).db, tenantId, 'LstNews', email)
    ).toEqual({ state: 'draft', name: ours, flowId: 'Flw9' })
    expect(adopted.write).not.toHaveBeenCalled()
    expect(adopted.createWelcomeFlow).not.toHaveBeenCalled()
    // No flow yet: the template made before is reused, not made again.
    const c = client()
    mocks.live.mockResolvedValue({ client: c })
    await ensureWelcomeFlow(database([failed]).db, tenantId, 'LstNews', email)
    expect(c.write).not.toHaveBeenCalled()
    expect(c.createWelcomeFlow).toHaveBeenCalledWith(
      expect.objectContaining({ templateId: 'Tpl7' })
    )
  })

  it('records a failure in plain words (the write lock)', async () => {
    const c = client({
      write: vi.fn(async () => {
        throw new KlaviyoError('write_locked', { endpoint: '/api/templates' })
      })
    })
    mocks.live.mockResolvedValue({ client: c })
    const state = await ensureWelcomeFlow(
      database().db,
      tenantId,
      'LstNews',
      email
    )
    expect(state).toMatchObject({ state: 'failed' })
    expect(state.state === 'failed' && state.note).toMatch(
      /switched off.*code on screen/
    )
    expect(mocks.serviceRpc).toHaveBeenCalledWith(
      'finish_popup_welcome_flow',
      expect.objectContaining({ state: 'failed', token: 'tok-1' })
    )
  })

  it('reads GROS’s flow for exactly this code; an older code needs a new one', async () => {
    const draft: Row = { code: 'WELCOME20', flow_id: 'Flw1', state: 'draft' }
    expect(
      await readWelcome(database([draft]).db, tenantId, 'LstNews', 'WELCOME20')
    ).toEqual({ state: 'draft', name: ours, flowId: 'Flw1' })
    const old: Row = { code: 'OLD10', flow_id: 'Flw0', state: 'live' }
    expect(
      await readWelcome(database([old]).db, tenantId, 'LstNews', 'WELCOME20')
    ).toEqual({ state: 'needs_update', oldCode: 'OLD10' })
    mocks.live.mockResolvedValue({
      error: 'Klaviyo is not switched on for live reading.'
    })
    expect(
      await readWelcome(database().db, tenantId, 'LstNews', 'WELCOME20')
    ).toEqual({
      state: 'unknown',
      note: 'Klaviyo is not switched on for live reading.'
    })
  })

  it('remembers Klaviyo’s answer for a minute, so the page does not ask every time', async () => {
    const c = client()
    mocks.live.mockResolvedValue({ client: c })
    await readWelcome(database().db, tenantId, 'LstNews', 'WELCOME20')
    await readWelcome(database().db, tenantId, 'LstNews', 'WELCOME20')
    expect(c.get).toHaveBeenCalledTimes(1)
    await readWelcome(database().db, tenantId, 'LstNews', 'WELCOME20', {
      fresh: true
    })
    expect(c.get).toHaveBeenCalledTimes(2)
  })

  it('switches older GROS flows on the list back to draft first, then turns on only GROS’s own flow for this code', async () => {
    const c = client({
      get: vi.fn(async () => ({ data: { attributes: { status: 'live' } } }))
    })
    mocks.live.mockResolvedValue({ client: c })
    const own = database([
      { code: 'WELCOME20', flow_id: 'Flw1', state: 'draft' },
      { code: 'OLD10', flow_id: 'Flw0', state: 'live' }
    ])
    expect(
      await turnOnWelcome(own.db, tenantId, 'LstNews', 'WELCOME20')
    ).toEqual({ ok: true })
    expect(c.setWelcomeFlowStatus.mock.calls).toEqual([
      ['Flw0', 'draft'],
      ['Flw1', 'live']
    ])
    expect(mocks.serviceRpc).toHaveBeenCalledWith('mark_popup_welcome_flow', {
      t: tenantId,
      list: 'LstNews',
      code: 'WELCOME20',
      flow: 'Flw1',
      state: 'live'
    })
    expect(mocks.serviceRpc).toHaveBeenCalledWith('mark_popup_welcome_flow', {
      t: tenantId,
      list: 'LstNews',
      code: 'OLD10',
      flow: 'Flw0',
      state: 'retired'
    })
    // Nothing of GROS's for this code: no Klaviyo call at all.
    c.setWelcomeFlowStatus.mockClear()
    expect(
      await turnOnWelcome(database().db, tenantId, 'LstNews', 'WELCOME20')
    ).toHaveProperty('error')
    expect(c.setWelcomeFlowStatus).not.toHaveBeenCalled()
    // Not confirmed live: says so.
    c.get.mockResolvedValue({ data: { attributes: { status: 'draft' } } })
    expect(
      await turnOnWelcome(
        database([{ code: 'X12', flow_id: 'Flw1', state: 'draft' }]).db,
        tenantId,
        'LstNews',
        'X12'
      )
    ).toEqual({
      error:
        'Klaviyo has not confirmed the welcome email is on. Check it in Klaviyo.'
    })
  })
})

describe('GROS never leaves a live popup without its email (second review)', () => {
  it('refuses Turn on while the live popup still sends another code by email, and changes nothing', async () => {
    const c = client()
    mocks.live.mockResolvedValue({ client: c })
    const own = database([
      { code: 'NEW20', flow_id: 'FlwB', state: 'draft' },
      { code: 'OLD10', flow_id: 'FlwA', state: 'live' }
    ])
    const answer = await turnOnWelcome(own.db, tenantId, 'LstNews', 'NEW20', [
      { list: 'LstNews', code: 'OLD10' }
    ])
    expect(answer).toEqual({
      error:
        'Your live popup still sends OLD10 with its welcome email. Go live with the new code first, then turn this one on.'
    })
    expect(c.setWelcomeFlowStatus).not.toHaveBeenCalled()
    expect(mocks.serviceRpc).not.toHaveBeenCalled()
  })

  it('turns nothing on when an older flow cannot be switched off (a retry finishes it)', async () => {
    const c = client({
      setWelcomeFlowStatus: vi.fn(async () => {
        throw new KlaviyoError('unavailable', { endpoint: '/api/flows' })
      })
    })
    mocks.live.mockResolvedValue({ client: c })
    const own = database([
      { code: 'NEW20', flow_id: 'FlwB', state: 'draft' },
      { code: 'OLD10', flow_id: 'FlwA', state: 'live' }
    ])
    const answer = await turnOnWelcome(own.db, tenantId, 'LstNews', 'NEW20')
    expect('error' in answer && answer.error).toMatch(/could not switch off/)
    expect(c.setWelcomeFlowStatus.mock.calls).toEqual([['FlwA', 'draft']])
    expect(mocks.serviceRpc).not.toHaveBeenCalled()
  })

  it('after Go live, retires every GROS welcome flow except the new live list and code', async () => {
    const c = client()
    mocks.live.mockResolvedValue({ client: c })
    const rows = [
      { list_id: 'LstNews', code: 'NEW20', flow_id: 'FlwB', state: 'draft' },
      { list_id: 'LstNews', code: 'OLD10', flow_id: 'FlwA', state: 'live' },
      { list_id: 'LstOld', code: 'NEW20', flow_id: 'FlwC', state: 'draft' }
    ]
    const chain: Record<string, unknown> = {}
    for (const m of ['select', 'eq', 'in']) chain[m] = () => chain
    chain.limit = async () => ({ data: rows, error: null })
    const db = { from: () => chain, rpc: vi.fn() } as never
    expect(
      await retireUnusedWelcomeFlows(db, tenantId, {
        list: 'LstNews',
        code: 'NEW20'
      })
    ).toEqual([])
    expect(c.setWelcomeFlowStatus.mock.calls).toEqual([['FlwA', 'draft']])
    expect(
      mocks.serviceRpc.mock.calls.map((x) => (x[1] as { flow: string }).flow)
    ).toEqual(['FlwA', 'FlwC'])
  })
})

describe('the monitor’s check of GROS’s welcome email (POP-AUTO-104)', () => {
  it('reads only GROS’s own live flow, and records it off when Klaviyo says so', async () => {
    const c = client({
      get: vi.fn(async () => ({ data: { attributes: { status: 'draft' } } }))
    })
    mocks.live.mockResolvedValue({ client: c })
    const { db, rpc } = database([
      { code: 'WELCOME20', flow_id: 'Flw1', state: 'live' }
    ])
    expect(await checkWelcomeFlow(db, tenantId, 'LstNews', 'WELCOME20')).toBe(
      'off'
    )
    expect(c.get).toHaveBeenCalledWith(
      '/api/flows/Flw1?fields[flow]=status,archived',
      'flows:read'
    )
    expect(rpc).toHaveBeenCalledWith('mark_popup_welcome_flow', {
      t: tenantId,
      list: 'LstNews',
      code: 'WELCOME20',
      flow: 'Flw1',
      state: 'off'
    })
    // The monitor reads Klaviyo as the server.
    expect(mocks.live).toHaveBeenCalledWith(
      expect.anything(),
      tenantId,
      expect.anything(),
      undefined,
      'worker'
    )
    // A GROS flow the live popup relies on that is only a draft or was
    // retired sends nothing: off, without asking Klaviyo.
    c.get.mockClear()
    for (const state of ['draft', 'retired'])
      expect(
        await checkWelcomeFlow(
          database([{ code: 'WELCOME20', flow_id: 'Flw1', state }]).db,
          tenantId,
          'LstNews',
          'WELCOME20'
        )
      ).toBe('off')
    // Nothing of GROS's for this code: none.
    expect(
      await checkWelcomeFlow(database([]).db, tenantId, 'LstNews', 'WELCOME20')
    ).toBe('none')
    expect(c.get).not.toHaveBeenCalled()
  })

  it('a deleted flow is off; Klaviyo not answering is unknown (nothing changes)', async () => {
    const deleted = client({
      get: vi.fn(async () => {
        throw new KlaviyoError('rejected', {
          endpoint: '/api/flows',
          status: 404
        })
      })
    })
    mocks.live.mockResolvedValue({ client: deleted })
    const row = { code: 'WELCOME20', flow_id: 'Flw1', state: 'live' }
    expect(
      await checkWelcomeFlow(
        database([row]).db,
        tenantId,
        'LstNews',
        'WELCOME20'
      )
    ).toBe('off')
    const down = client({
      get: vi.fn(async () => {
        throw new KlaviyoError('unavailable', { endpoint: '/api/flows' })
      })
    })
    mocks.live.mockResolvedValue({ client: down })
    const quiet = database([row])
    expect(
      await checkWelcomeFlow(quiet.db, tenantId, 'LstNews', 'WELCOME20')
    ).toBe('unknown')
    expect(quiet.rpc).not.toHaveBeenCalled()
  })

  it('a flow the owner turned on again in Klaviyo is live again', async () => {
    const c = client({
      get: vi.fn(async () => ({ data: { attributes: { status: 'live' } } }))
    })
    mocks.live.mockResolvedValue({ client: c })
    const { db, rpc } = database([
      { code: 'WELCOME20', flow_id: 'Flw1', state: 'off' }
    ])
    expect(await checkWelcomeFlow(db, tenantId, 'LstNews', 'WELCOME20')).toBe(
      'live'
    )
    expect(rpc).toHaveBeenCalledWith(
      'mark_popup_welcome_flow',
      expect.objectContaining({ state: 'live' })
    )
  })
})
