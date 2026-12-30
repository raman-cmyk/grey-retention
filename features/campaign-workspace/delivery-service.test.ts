// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
const m = vi.hoisted(() => ({ rpc: vi.fn(), mode: vi.fn(), table: vi.fn() }))
vi.mock('./delivery-store', () => ({
  deliveryRpc: () => m.rpc,
  campaignMode: m.mode,
  deliveryDb: () => ({ from: m.table })
}))
import { deliveryRequestService } from './delivery-service'
import type { DeliveryDb } from './delivery-store'
import type { ClientRequestContext } from '@/features/auth/domain/types'
const id = '00000000-0000-4000-8000-000000000001',
  other = '00000000-0000-4000-8000-000000000002'
const ctx: ClientRequestContext = {
  kind: 'client',
  tenantId: id,
  userId: other,
  tenantRole: 'owner',
  timezone: 'Asia/Kathmandu',
  tenantName: 'Example',
  tenantSlug: 'example'
}
function chain(result: unknown) {
  const q: { [key: string]: unknown } = {
    then: (yes: (r: unknown) => unknown) => Promise.resolve(result).then(yes)
  }
  for (const key of ['select', 'eq', 'maybeSingle']) q[key] = vi.fn(() => q)
  return q
}
const source = {
  id,
  updated_at: '2026-12-01T00:00:00Z',
  state: 'drafted',
  sample_draft: false,
  email: { plannedSendAt: '2099-04-03T04:15:00Z' }
}
const db = { from: vi.fn() } as unknown as DeliveryDb
const deps = { service: vi.fn(), kick: vi.fn(), automate: vi.fn() }
beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(db.from).mockReturnValue(
    chain({ data: source, error: null }) as never
  )
  m.table.mockReturnValue(chain({ data: null, error: null }))
  m.rpc.mockResolvedValue({ data: id, error: null })
  deps.service.mockReturnValue(db)
  m.mode.mockResolvedValue({ mode: 'manual', revision: 0 })
})
describe('campaign delivery authorization', () => {
  it('denies staff before accessing drafts or service credentials', async () => {
    await expect(
      deliveryRequestService(
        { op: 'mode' },
        { ...ctx, tenantRole: 'staff' },
        db,
        deps
      )
    ).rejects.toThrow('owner')
    expect(m.mode).not.toHaveBeenCalled()
    expect(deps.service).not.toHaveBeenCalled()
  })
  it('rejects tenant/provider overrides and missing confirmations', async () => {
    for (const x of [
      { op: 'setMode', mode: 'autopilot', revision: 0 },
      { op: 'setMode', mode: 'paused', revision: 0, confirmed: true },
      { op: 'mode', tenant: other },
      {
        op: 'schedule',
        build: id,
        date: '2099-04-03',
        time: '10:00',
        confirmed: true,
        campaign_id: 'foreign'
      }
    ])
      await expect(deliveryRequestService(x, ctx, db, deps)).rejects.toThrow()
    expect(m.rpc).not.toHaveBeenCalled()
  })
  it('sets the mode through authenticated compare-and-swap only', async () => {
    await deliveryRequestService(
      { op: 'setMode', mode: 'manual', revision: 3, confirmed: true },
      ctx,
      db,
      deps
    )
    expect(m.rpc).toHaveBeenCalledWith('set_campaign_mode', {
      t: id,
      expected: 3,
      choice: 'manual',
      confirmed: true
    })
    expect(deps.service).not.toHaveBeenCalled()
    expect(deps.automate).toHaveBeenCalledOnce()
  })
  it('does not start workers after a stale mode change', async () => {
    m.rpc.mockResolvedValue({ data: null, error: { code: 'PT409' } })
    await expect(
      deliveryRequestService(
        { op: 'setMode', mode: 'autopilot', revision: 3, confirmed: true },
        ctx,
        db,
        deps
      )
    ).rejects.toThrow('changed')
    expect(deps.automate).not.toHaveBeenCalled()
  })
  it('requires an owned existing draft before a privileged queue call', async () => {
    vi.mocked(db.from).mockReturnValue(
      chain({ data: null, error: null }) as never
    )
    await expect(
      deliveryRequestService(
        {
          op: 'schedule',
          build: id,
          date: '2099-04-03',
          time: '10:00',
          confirmed: true
        },
        ctx,
        db,
        deps
      )
    ).rejects.toThrow('unavailable')
    expect(deps.service).not.toHaveBeenCalled()
  })
  it('uses the store timezone and canonical source revision for scheduling', async () => {
    await deliveryRequestService(
      {
        op: 'schedule',
        build: id,
        date: '2099-04-03',
        time: '10:00',
        confirmed: true
      },
      ctx,
      db,
      deps
    )
    expect(m.rpc).toHaveBeenCalledWith('queue_build_delivery', {
      t: id,
      actor: other,
      build: id,
      source_updated: source.updated_at,
      override_at: '2099-04-03T04:15:00.000Z'
    })
    expect(deps.kick).toHaveBeenCalledWith(id)
  })
  it('shows local dates from a saved future draft without queueing', async () => {
    expect(
      await deliveryRequestService({ op: 'read', build: id }, ctx, db, deps)
    ).toMatchObject({
      date: '2099-04-03',
      time: '10:00',
      timezone: ctx.timezone,
      ready: true
    })
    expect(m.rpc).not.toHaveBeenCalled()
  })
  it('uses an owner CAS command for an explicit pullback', async () => {
    await deliveryRequestService(
      { op: 'pullback', id, revision: 4, confirmed: true },
      ctx,
      db,
      deps
    )
    expect(m.rpc).toHaveBeenCalledWith('change_build_delivery', {
      t: id,
      target: id,
      expected: 4,
      action: 'pullback'
    })
    expect(deps.kick).toHaveBeenCalledWith(id)
  })
  it('continues only an existing owned queued intent during status polling', async () => {
    m.table.mockReturnValue(
      chain({
        data: {
          id: other,
          revision: 1,
          intent: 'schedule',
          state: 'checking',
          send_at: '2099-04-03T04:15:00Z',
          progress: 'Checking',
          error: null
        },
        error: null
      })
    )
    await deliveryRequestService({ op: 'read', build: id }, ctx, db, deps)
    expect(deps.kick).toHaveBeenCalledWith(other)
    expect(m.rpc).not.toHaveBeenCalled()
  })
})
