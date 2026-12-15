// @vitest-environment node
import { describe, it, expect, vi } from 'vitest'
vi.mock('server-only', () => ({}))
import { continueBuildDelivery } from './delivery-runner'
import type { DeliveryDb } from './delivery-store'
function fixture(states: string[]) {
  let i = 0
  const q: Record<string, unknown> = {
    maybeSingle: vi.fn(async () => ({
      data: {
        state: states[Math.min(i++, states.length - 1)],
        available_at: '2099-04-03T10:00:00Z'
      },
      error: null
    }))
  }
  for (const n of ['select', 'eq']) q[n] = vi.fn(() => q)
  return { db: { from: () => q } as unknown as DeliveryDb }
}
describe('post-response durable delivery acceleration', () => {
  it('continues an authorized intent to confirmed schedule while preserving its database queue', async () => {
    const s = fixture(['checking', 'scheduled']),
      run = vi.fn().mockResolvedValue(true),
      wait = vi.fn().mockResolvedValue(undefined)
    await continueBuildDelivery(s.db, 'saved-job', { run, wait })
    expect(run).toHaveBeenCalledTimes(2)
    expect(run).toHaveBeenCalledWith(s.db, 'saved-job')
    expect(wait).toHaveBeenCalledWith(5000)
  })
  it('stops on unknown or blocked state without retrying the provider write', async () => {
    for (const state of ['unknown', 'blocked', 'ready']) {
      const s = fixture([state]),
        run = vi.fn().mockResolvedValue(true),
        wait = vi.fn()
      await continueBuildDelivery(s.db, 'saved-job', { run, wait })
      expect(run).toHaveBeenCalledOnce()
      expect(wait).not.toHaveBeenCalled()
    }
  })
  it('bounds progress attempts even when another request keeps the job checking', async () => {
    const s = fixture(['checking']),
      run = vi.fn().mockResolvedValue(true),
      wait = vi.fn().mockResolvedValue(undefined)
    await continueBuildDelivery(s.db, 'saved-job', {
      run,
      wait,
      now: () => 1000
    })
    expect(run).toHaveBeenCalledTimes(12)
  })
  it('does not poll alongside another request holding the lease', async () => {
    const s = fixture(['checking']),
      run = vi.fn().mockResolvedValue(false),
      wait = vi.fn()
    await continueBuildDelivery(s.db, 'saved-job', { run, wait })
    expect(run).toHaveBeenCalledOnce()
    expect(wait).not.toHaveBeenCalled()
  })
})
