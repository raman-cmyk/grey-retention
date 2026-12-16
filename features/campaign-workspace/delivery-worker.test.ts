// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
const read = vi.hoisted(() => vi.fn())
vi.mock('@/lib/providers/klaviyo/drafts', () => ({ readDraft: read }))
import { runBuildDelivery } from './delivery-worker'
import type { DeliveryDb } from './delivery-store'
const id = '00000000-0000-4000-8000-000000000001'
function setup(extra: Record<string, unknown> = {}) {
  const row = {
    id,
    tenant_id: id,
    actor_id: id,
    build_id: id,
    revision: 1,
    intent: 'schedule',
    state: 'queued',
    send_at: '2099-04-03T14:00:00Z',
    timezone: 'UTC',
    campaign_id: 'C01',
    message_id: 'M01',
    snapshot_email: {},
    snapshot_push: {},
    started: false,
    checks: 0,
    progress: 'Checking',
    error: null,
    lease_token: id,
    lease_until: '2099-01-01T00:00:00Z',
    available_at: '2026-01-01T00:00:00Z',
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    mode_revision: null,
    automation_hold: false,
    ...extra
  }
  const rpc = vi.fn(async (name: string) => ({
    data: name === 'claim_build_delivery' ? row : null,
    error: null as { code?: string } | null
  }))
  const db = { rpc } as unknown as DeliveryDb
  const schedule = vi.fn(),
    revert = vi.fn(),
    preflight = vi.fn().mockResolvedValue({})
  const deps = {
    connect: vi
      .fn()
      .mockResolvedValue({ scheduleMessage: schedule, revertCampaign: revert }),
    preflight,
    enabled: () => true
  }
  const patches = () =>
    rpc.mock.calls
      .filter(([n]) => n === 'save_build_delivery')
      .map(
        (c) =>
          (c as unknown as [string, { patch: Record<string, unknown> }])[1]
            .patch
      )
  return { db, row, rpc, deps, schedule, revert, preflight, patches }
}
beforeEach(() => {
  vi.clearAllMocks()
  read.mockResolvedValue({ status: 'draft', campaignId: 'C01' })
})
describe('durable delivery of existing built emails', () => {
  it('runs fresh QA and saves intent before requesting one future schedule', async () => {
    const s = setup()
    await runBuildDelivery(s.db, id, s.deps)
    expect(s.preflight).toHaveBeenCalledOnce()
    expect(s.schedule).toHaveBeenCalledWith('M01', '2099-04-03T14:00:00Z')
    expect(s.patches()[0]).toMatchObject({ started: true, state: 'checking' })
    expect(s.patches().at(-1)).toMatchObject({
      state: 'checking',
      release: true
    })
  })
  it('does not write if fresh brand or audience checks fail', async () => {
    const s = setup()
    s.preflight.mockRejectedValue(new Error('Audience changed.'))
    await runBuildDelivery(s.db, id, s.deps)
    expect(s.schedule).not.toHaveBeenCalled()
    expect(s.patches().at(-1)).toMatchObject({
      state: 'blocked',
      error: 'Audience changed.'
    })
  })
  it('does not mutate after a lost intent-save lease', async () => {
    const s = setup()
    s.rpc.mockImplementation(async (name) => ({
      data: name === 'claim_build_delivery' ? s.row : null,
      error: name === 'claim_build_delivery' ? null : { code: 'PT409' }
    }))
    // The claim succeeds, but persisting the write intent loses its lease.
    await runBuildDelivery(s.db, id, s.deps)
    expect(s.schedule).not.toHaveBeenCalled()
  })
  it('holds an interrupted provider write as unknown', async () => {
    const s = setup()
    s.schedule.mockRejectedValue(new Error('Timeout'))
    await runBuildDelivery(s.db, id, s.deps)
    expect(s.schedule).toHaveBeenCalledOnce()
    expect(s.patches().at(-1)).toMatchObject({ state: 'unknown' })
  })
  it('reconciles a previous request without resubmitting it', async () => {
    const s = setup({ started: true, state: 'checking' })
    await runBuildDelivery(s.db, id, s.deps)
    expect(s.schedule).not.toHaveBeenCalled()
    expect(s.preflight).not.toHaveBeenCalled()
    expect(s.patches().at(-1)).toMatchObject({ checks: 1, state: 'checking' })
  })
  it('bounds reconciliation without claiming an uncertain schedule completed', async () => {
    const s = setup({ started: true, state: 'checking', checks: 5 })
    await runBuildDelivery(s.db, id, s.deps)
    expect(s.patches().at(-1)).toMatchObject({ state: 'unknown', checks: 6 })
    expect(s.schedule).not.toHaveBeenCalled()
  })
  it('requires the exact provider campaign and time to confirm scheduled', async () => {
    const s = setup({ started: true })
    read.mockResolvedValue({
      status: 'scheduled',
      campaignId: 'C01',
      sendTime: '2099-04-03T14:00:00Z'
    })
    await runBuildDelivery(s.db, id, s.deps)
    expect(s.patches().at(-1)).toMatchObject({ state: 'scheduled' })
    expect(s.schedule).not.toHaveBeenCalled()
  })
  it('never treats a foreign campaign id as our draft', async () => {
    const s = setup()
    read.mockResolvedValue({ status: 'draft', campaignId: 'FOREIGN' })
    await runBuildDelivery(s.db, id, s.deps)
    expect(s.schedule).not.toHaveBeenCalled()
    expect(s.patches().at(-1)).toMatchObject({ state: 'blocked' })
  })
  it('pulls back only a confirmed scheduled campaign and waits for read-back', async () => {
    const s = setup({ intent: 'pullback' })
    read.mockResolvedValue({ status: 'scheduled', campaignId: 'C01' })
    await runBuildDelivery(s.db, id, s.deps)
    expect(s.revert).toHaveBeenCalledWith('C01')
    expect(s.patches().at(-1)).toMatchObject({ state: 'checking' })
  })
  it('unlocks a pulled-back campaign only when the provider reports draft', async () => {
    const s = setup({ intent: 'pullback', started: true })
    await runBuildDelivery(s.db, id, s.deps)
    expect(s.revert).not.toHaveBeenCalled()
    expect(s.patches().at(-1)).toMatchObject({ state: 'ready' })
  })
  it('retains the global write gate for scheduling and pullback', async () => {
    const s = setup()
    await runBuildDelivery(s.db, id, { ...s.deps, enabled: () => false })
    expect(s.schedule).not.toHaveBeenCalled()
    expect(s.patches().at(-1)).toMatchObject({ state: 'blocked' })
  })
})
