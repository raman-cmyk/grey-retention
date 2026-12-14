// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
import {
  InMemoryBudgetLedger,
  SupabaseBudgetLedger,
  type AiBudgetGroup
} from '@/features/ai/budget-ledger'
import type { AiCall } from '@/features/agents/runtime'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import {
  referenceDesignBudget,
  referenceDesignBudgetGroup,
  referenceDesignCall
} from './budget'

const tenant = '00000000-0000-4000-8000-000000000101'
const id = '00000000-0000-4000-8000-000000000001'
const group: AiBudgetGroup = { kind: 'reference-email', id }
const call: Parameters<AiCall>[0] = {
  tenantId: tenant,
  callerKey: 'reference-fixture',
  purpose: 'plan',
  request: {
    system: 'Build complete HTML.',
    user: 'Synthetic design data',
    responseKind: 'json',
    maxOutputTokens: 40000,
    temperature: 0.2,
    reasoningEffort: 'medium'
  }
}
const reserve = (
  ledger: InMemoryBudgetLedger,
  operationId: string,
  estimateMicro: number,
  budgetGroup = group
) =>
  ledger.reserve({
    tenantId: tenant,
    operationId,
    estimateMicro,
    feature: 'design',
    budgetGroup
  })

describe('whole-design AI budget policy', () => {
  it('groups campaign revisions and chat repairs by immutable UUID, never checkpoint or attempt', () => {
    expect(referenceDesignBudgetGroup(id)).toEqual(group)
    expect(referenceDesignBudgetGroup(id + ':1')).toEqual(group)
    expect(referenceDesignBudgetGroup(id + ':97')).toEqual(group)
    for (const input of [
      'not-a-uuid',
      id + ':attempt',
      id + ':1:0',
      id + '\n:1'
    ])
      expect(referenceDesignBudgetGroup(input)).toBeNull()
    expect(referenceDesignBudget.defaultAllowanceMicro).toBe(3_000_000)
    expect(referenceDesignBudget.targetMicro).toBe(500_000)
  })
  it('retains full answer room, caps prompt inflation and bounds additional thinking', () => {
    expect(referenceDesignCall(call, group, false)).toMatchObject({
      budgetGroup: group,
      purpose: 'plan',
      request: { maxOutputTokens: 14000, reasoningEffort: 'high' }
    })
    expect(referenceDesignCall(call, group, true).request.reasoningEffort).toBe(
      'medium'
    )
    expect(
      referenceDesignCall(call, group, false, 'low').request.reasoningEffort
    ).toBe('low')
    expect(
      referenceDesignCall(
        { ...call, request: { ...call.request, maxOutputTokens: 1500 } },
        group,
        false
      ).request.maxOutputTokens
    ).toBe(1500)
    expect(call.request.maxOutputTokens).toBe(40000)
  })
  it('counts unknown provider intent at its full reservation and includes repairs in the same ceiling', async () => {
    const ledger = new InMemoryBudgetLedger(10_000_000)
    expect((await reserve(ledger, 'ai:initial', 600000)).ok).toBe(true)
    expect(await reserve(ledger, 'ai:repair', 400001)).toEqual({
      ok: false,
      code: 'cap_reached'
    })
    expect((await reserve(ledger, 'ai:repair-fit', 400000)).ok).toBe(true)
    expect(await reserve(ledger, 'ai:manual-retry:revision2', 1)).toEqual({
      ok: false,
      code: 'cap_reached'
    })
    expect(ledger.spentMicro(tenant)).toBe(1_000_000)
  })
  it('releases only proven unused cost and keeps separate design budgets independent', async () => {
    const ledger = new InMemoryBudgetLedger(10_000_000)
    const first = await reserve(ledger, 'ai:initial', 800000)
    if (!first.ok) throw new Error('Expected reservation')
    await ledger.settle({
      tenantId: tenant,
      reservationId: first.reservationId,
      actualMicro: 100000,
      budgetGroup: group
    })
    expect((await reserve(ledger, 'ai:repair', 900000)).ok).toBe(true)
    expect(
      (
        await reserve(ledger, 'ai:other', 1000000, {
          ...group,
          id: '00000000-0000-4000-8000-000000000002'
        })
      ).ok
    ).toBe(true)
  })
  it('retains stricter tenant caps and records reported overruns without hiding future spend', async () => {
    const small = new InMemoryBudgetLedger(1000)
    expect(await reserve(small, 'ai:too-large-for-tenant', 1001)).toEqual({
      ok: false,
      code: 'cap_reached'
    })
    const ledger = new InMemoryBudgetLedger(10_000_000)
    const first = await reserve(ledger, 'ai:initial', 900000)
    if (!first.ok) throw new Error('Expected reservation')
    await ledger.settle({
      tenantId: tenant,
      reservationId: first.reservationId,
      actualMicro: 1100000,
      budgetGroup: group
    })
    expect(ledger.spentMicro(tenant)).toBe(1100000)
    expect(await reserve(ledger, 'ai:blocked-after-overrun', 1)).toEqual({
      ok: false,
      code: 'cap_reached'
    })
  })
  it('routes grouped reservations and settlements through atomic durable RPCs, preserving existing feature labels', async () => {
    const rpc = vi.fn(async () => ({ data: id, error: null }))
    const ledger = new SupabaseBudgetLedger({
      rpc
    } as unknown as SupabaseClient<Database>)
    const result = await ledger.reserve({
      tenantId: tenant,
      operationId: 'ai:gros-preparation',
      feature: 'gros',
      estimateMicro: 250000,
      budgetGroup: group
    })
    expect(result.ok).toBe(true)
    expect(rpc).toHaveBeenLastCalledWith('reserve_reference_design_usage', {
      t: tenant,
      design: id,
      operation: 'ai:gros-preparation',
      feature: 'gros',
      estimate: 250000
    })
    await ledger.settle({
      tenantId: tenant,
      reservationId: id,
      actualMicro: 123456,
      budgetGroup: group
    })
    expect(rpc).toHaveBeenLastCalledWith('settle_reference_design_usage', {
      t: tenant,
      design: id,
      reservation: id,
      actual: 123456
    })
  })
  it('fails closed when durable cap is exhausted or identity is invalid', async () => {
    const rpc = vi.fn(async () => ({
      data: null,
      error: {
        code: '23514',
        message: 'Design AI budget exhausted; no AI request was sent'
      }
    }))
    const ledger = new SupabaseBudgetLedger({
      rpc
    } as unknown as SupabaseClient<Database>)
    expect(
      await ledger.reserve({
        tenantId: tenant,
        operationId: 'ai:rejected',
        feature: 'design',
        estimateMicro: 1,
        budgetGroup: group
      })
    ).toEqual({ ok: false, code: 'cap_reached' })
    rpc.mockClear()
    expect(
      await ledger.reserve({
        tenantId: null,
        operationId: 'ai:invalid',
        feature: 'design',
        estimateMicro: 1,
        budgetGroup: group
      })
    ).toEqual({ ok: false, code: 'ledger_unavailable' })
    expect(rpc).not.toHaveBeenCalled()
  })
})
