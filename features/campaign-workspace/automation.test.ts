// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
const m = vi.hoisted(() => ({
  rpc: vi.fn(),
  ready: vi.fn(),
  modes: vi.fn(),
  refs: vi.fn(),
  mode: vi.fn(),
  preflight: vi.fn(),
  placed: vi.fn()
}))
vi.mock('./delivery-store', () => ({
  deliveryDb: () => ({ from: () => m.modes() }),
  deliveryRpc: () => m.rpc,
  campaignMode: m.mode
}))
vi.mock('@/features/email-replica/campaign-store', () => ({
  campaignTable: () => m.refs()
}))
vi.mock('@/features/email-replica/campaign-checks', () => ({
  schedulePreflight: m.preflight
}))
vi.mock('@/features/autopilot/store', () => ({ autopilotRpc: () => m.ready }))
vi.mock('./move-store', () => ({ placedAt: m.placed }))
import { runCampaignAutomation } from './automation'
import type { DeliveryDb } from './delivery-store'
const id = '00000000-0000-4000-8000-000000000001',
  actor = '00000000-0000-4000-8000-000000000002',
  db = {} as DeliveryDb
function query(data: unknown) {
  const q: Record<string, unknown> = {
    then: (yes: (r: unknown) => unknown) =>
      Promise.resolve({ data, error: null }).then(yes)
  }
  for (const name of [
    'select',
    'in',
    'eq',
    'not',
    'or',
    'lte',
    'order',
    'limit'
  ])
    q[name] = vi.fn(() => q)
  return q
}
let modes: unknown[], refs: unknown[]
const reference = {
  id,
  tenant_id: id,
  actor_id: actor,
  reference_id: id,
  revision: 2,
  timezone: 'UTC',
  state: 'ready',
  progress: 'Ready',
  error: null,
  draft: {
    subject: 'Collection',
    preview: 'New collection',
    html: '<p>Collection</p>',
    links: ['https://example.test']
  },
  edits: null,
  checkpoint: {
    setup: {
      id,
      title: 'Launch',
      brief: 'Introduce the collection',
      goal: 'Launch collection',
      date: '2099-04-03',
      time: '10:00',
      products: [{ id: 'one', title: 'Product' }],
      offer: null,
      audience: { id: 'Engaged90', label: 'Engaged 90 days' }
    }
  },
  send_at: null,
  image_path: 'desktop',
  phone_path: 'phone',
  source_path: 'source',
  lease_token: null,
  lease_until: null
}
beforeEach(() => {
  vi.clearAllMocks()
  modes = [{ tenant_id: id, actor_id: actor, mode: 'autopilot', revision: 3 }]
  refs = []
  m.modes.mockImplementation(() => query(modes))
  m.refs.mockImplementation(() => query(refs))
  m.ready.mockResolvedValue({ data: [id], error: null })
  m.mode.mockResolvedValue({ mode: 'autopilot', revision: 3 })
  m.preflight.mockResolvedValue({})
  m.placed.mockResolvedValue(null)
  m.rpc.mockImplementation(async (name: string) => ({
    data:
      name === 'auto_build_candidates'
        ? [{ id, updated_at: '2099-01-01T00:00:00Z' }]
        : null,
    error: null
  }))
})
describe('bounded campaign autopilot sweep', () => {
  it('rotates workspace sweeps and queues only server-selected build snapshots', async () => {
    expect(await runCampaignAutomation(db)).toEqual({ queued: 1, blocked: 0 })
    expect(m.rpc).toHaveBeenCalledWith('touch_campaign_automation', {
      t: id,
      expected: 3
    })
    expect(m.rpc).toHaveBeenCalledWith('queue_build_delivery', {
      t: id,
      actor,
      build: id,
      source_updated: '2099-01-01T00:00:00Z',
      auto_revision: 3
    })
  })
  it('does not queue after owner mode changes', async () => {
    m.mode.mockResolvedValue({ mode: 'manual', revision: 4 })
    expect((await runCampaignAutomation(db)).queued).toBe(0)
    expect(m.rpc.mock.calls.some(([n]) => n === 'queue_build_delivery')).toBe(
      false
    )
  })
  it('queues nothing when what the owner allowed cannot be read', async () => {
    refs = [reference]
    m.ready.mockResolvedValue({ data: null, error: { code: '42501' } })
    expect(await runCampaignAutomation(db)).toEqual({ queued: 0, blocked: 1 })
    expect(m.refs).not.toHaveBeenCalled()
  })
  it('reads only the designs the owner called final or Autopilot planned', async () => {
    const reads = query([reference])
    m.refs.mockImplementation(() => reads)
    await runCampaignAutomation(db)
    expect(reads.in).toHaveBeenCalledWith('id', [id])
  })
  it('only reconciles pause while paused', async () => {
    modes = [{ tenant_id: id, actor_id: actor, mode: 'paused', revision: 4 }]
    await runCampaignAutomation(db)
    expect(m.rpc).toHaveBeenCalledWith('reconcile_campaign_pause', { t: id })
    expect(m.refs).not.toHaveBeenCalled()
    expect(m.preflight).not.toHaveBeenCalled()
  })
  it('runs fresh content/audience checks before automatic reference delivery', async () => {
    refs = [reference]
    await runCampaignAutomation(db)
    expect(m.preflight).toHaveBeenCalledWith(
      db,
      expect.objectContaining({
        send_at: '2099-04-03T10:00:00.000Z',
        edits: expect.objectContaining({ audience: 'Engaged90' })
      })
    )
    expect(m.rpc).toHaveBeenCalledWith(
      'queue_auto_reference',
      expect.objectContaining({
        t: id,
        actor,
        campaign: id,
        expected: 2,
        mode_revision: 3
      })
    )
  })
  it('backs off failed reference checks without generating or writing', async () => {
    refs = [reference]
    m.preflight.mockRejectedValue(new Error('Expired offer'))
    await runCampaignAutomation(db)
    expect(m.rpc).toHaveBeenCalledWith('defer_auto_reference', {
      t: id,
      campaign: id,
      expected: 2
    })
    expect(m.rpc.mock.calls.some(([n]) => n === 'queue_auto_reference')).toBe(
      false
    )
  })
  it('does not opt an individually pulled-back draft back into autopilot', async () => {
    refs = [
      {
        ...reference,
        checkpoint: { ...reference.checkpoint, autopilotHold: true }
      }
    ]
    await runCampaignAutomation(db)
    expect(m.preflight).not.toHaveBeenCalled()
  })
  it('backs off rejected build queues so later candidates can proceed', async () => {
    m.rpc.mockImplementation(async (name: string) => ({
      data:
        name === 'auto_build_candidates'
          ? [{ id, updated_at: '2099-01-01T00:00:00Z' }]
          : null,
      error: name === 'queue_build_delivery' ? { code: '23514' } : null
    }))
    expect((await runCampaignAutomation(db)).blocked).toBe(1)
    expect(m.rpc).toHaveBeenCalledWith('defer_auto_build', {
      t: id,
      build: id,
      expected: '2099-01-01T00:00:00Z'
    })
  })
})
