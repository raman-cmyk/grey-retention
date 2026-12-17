// @vitest-environment node
import { expect, it, vi } from 'vitest'
import type { BudgetLedger } from '@/features/ai/budget-ledger'
import { protectV9Finish } from './budget'

vi.mock('server-only', () => ({}))

const input = {
  tenantId: '00000000-0000-4000-8000-000000000001',
  operationId: 'map',
  feature: 'playbook' as const,
  estimateMicro: 200000
}

it('checks finishing headroom before delegating to the atomic reservation', async () => {
  const reserve = vi.fn<BudgetLedger['reserve']>().mockResolvedValue({
    ok: true,
    reservationId: 'reserved'
  })
  const settle = vi.fn<BudgetLedger['settle']>()
  const remaining = vi
    .fn()
    .mockResolvedValueOnce(999999)
    .mockResolvedValueOnce(1000000)
  const ledger = protectV9Finish({ reserve, settle }, remaining, 800000)
  await expect(ledger.reserve(input)).resolves.toEqual({
    ok: false,
    code: 'cap_reached'
  })
  expect(reserve).not.toHaveBeenCalled()
  await expect(ledger.reserve(input)).resolves.toEqual({
    ok: true,
    reservationId: 'reserved'
  })
  expect(reserve).toHaveBeenCalledWith(input)
  const usage = {
    tenantId: input.tenantId,
    reservationId: 'reserved',
    actualMicro: 20000
  }
  await ledger.settle(usage)
  expect(settle).toHaveBeenCalledWith(usage)
})

it('makes no reservation if allowance data is unavailable', async () => {
  const reserve = vi.fn<BudgetLedger['reserve']>()
  const remaining = vi.fn().mockRejectedValue(new Error('unavailable'))
  const ledger = protectV9Finish(
    { reserve, settle: vi.fn() },
    remaining,
    800000
  )
  await expect(ledger.reserve(input)).resolves.toEqual({
    ok: false,
    code: 'ledger_unavailable'
  })
  expect(reserve).not.toHaveBeenCalled()
})
