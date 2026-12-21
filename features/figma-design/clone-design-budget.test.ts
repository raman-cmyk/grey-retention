// @vitest-environment node
import { it, expect, vi } from 'vitest'
vi.mock('server-only', () => ({}))
import { ensureCloneDesignBudget } from './clone-design-budget'
import type { FigmaJob } from './jobs'
const job = {
  id: '11111111-1111-4111-8111-111111111111',
  lease_token: '22222222-2222-4222-8222-222222222222',
  tenant_id: '33333333-3333-4333-8333-333333333333',
  consumer_id: '44444444-4444-4444-8444-444444444444'
} as FigmaJob
const low = {
  ceilingMicro: 3000000,
  actualMicro: 2000000,
  heldMicro: 900000,
  remainingMicro: 100000
}
it('pauses with the current lease before any new model intent when headroom is insufficient', async () => {
  const rpc = vi
    .fn()
    .mockResolvedValueOnce({ data: low, error: null })
    .mockResolvedValueOnce({ data: true, error: null })
  await expect(
    ensureCloneDesignBudget({ rpc } as never, job, 200000)
  ).rejects.toThrow('clone_budget_paused')
  expect(rpc.mock.calls[1]).toEqual([
    'pause_figma_design_budget',
    { job: job.id, lease: job.lease_token, required_micro: 200000 }
  ])
  expect(rpc).toHaveBeenCalledTimes(2)
})
it('allows a concurrent approval without falsely pausing or resetting held usage', async () => {
  const high = { ...low, ceilingMicro: 5000000, remainingMicro: 2100000 },
    rpc = vi
      .fn()
      .mockResolvedValueOnce({ data: low, error: null })
      .mockResolvedValueOnce({ data: false, error: null })
      .mockResolvedValueOnce({ data: high, error: null })
  expect(await ensureCloneDesignBudget({ rpc } as never, job, 200000)).toEqual(
    high
  )
})
it('stops if the live lease is rejected', async () => {
  const rpc = vi
    .fn()
    .mockResolvedValueOnce({ data: low, error: null })
    .mockResolvedValueOnce({ data: null, error: { code: 'PT409' } })
  await expect(
    ensureCloneDesignBudget({ rpc } as never, job, 200000)
  ).rejects.toThrow('clone_budget_pause_failed')
  expect(rpc).toHaveBeenCalledTimes(2)
})
