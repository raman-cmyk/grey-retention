// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
import { runAi } from './run'
import { InMemoryBudgetLedger } from './budget-ledger'
const tenantId = '00000000-0000-4000-8000-000000000101'
const budgetGroup = {
  kind: 'reference-email' as const,
  id: '00000000-0000-4000-8000-000000000102'
}
const request = {
  system: 'Use the verified facts.',
  user: 'Write one line.',
  maxOutputTokens: 256,
  temperature: 0,
  responseKind: 'json' as const,
  schema: { name: 'line', definition: { type: 'object' } }
}
const response = (inputTokens = 500) =>
  new Response(
    JSON.stringify({
      candidates: [
        {
          content: { parts: [{ text: '{"line":"Own brand"}' }] },
          finishReason: 'STOP'
        }
      ],
      usageMetadata: { promptTokenCount: inputTokens, candidatesTokenCount: 20 }
    }),
    { status: 200 }
  )
// Pinned to the label model these costs were worked out at.
const env = {
  GEMINI_API_KEY: 'test-key',
  GEMINI_LABEL_MODEL: 'gemini-2.5-flash-lite'
} as unknown as NodeJS.ProcessEnv
describe('durable design budget dispatch metadata', () => {
  it('carries the stable group through reservation and truthful settlement without provider metadata', async () => {
    const ledger = new InMemoryBudgetLedger(5_000_000)
    const reserve = vi.spyOn(ledger, 'reserve')
    const settle = vi.spyOn(ledger, 'settle')
    const fetch = vi.fn(async () => response())
    const result = await runAi(
      {
        tenantId,
        callerKey: 'grouped',
        purpose: 'label',
        budgetGroup,
        request
      },
      { ledger, env, fetch }
    )
    expect(result).toMatchObject({ ok: true, costMicro: 58, settled: true })
    expect(reserve).toHaveBeenCalledWith(
      expect.objectContaining({ budgetGroup })
    )
    expect(settle).toHaveBeenCalledWith(
      expect.objectContaining({ budgetGroup, actualMicro: 58 })
    )
    const sent = (
      fetch.mock.calls as unknown as [unknown, RequestInit][]
    )[0]?.[1]?.body
    expect(String(sent)).not.toContain('budgetGroup')
  })
  it('rejects a malformed or foreign budget kind before a reservation or provider call', async () => {
    const ledger = new InMemoryBudgetLedger(5_000_000)
    const fetch = vi.fn()
    const result = await runAi(
      {
        tenantId,
        callerKey: 'bad-group',
        purpose: 'label',
        budgetGroup: { ...budgetGroup, id: 'bad' },
        request
      },
      { ledger, env, fetch }
    )
    expect(result).toEqual({ ok: false, code: 'rejected_request' })
    expect(ledger.reservations.size).toBe(0)
    expect(fetch).not.toHaveBeenCalled()
  })
  it('counts an uncertain reservation against the same whole-design cap without recording actual usage', async () => {
    const ledger = new InMemoryBudgetLedger(5_000_000)
    const settle = vi.spyOn(ledger, 'settle')
    const fetch = vi.fn(
      async () =>
        new Response(
          JSON.stringify({ error: { code: 503, status: 'UNAVAILABLE' } }),
          { status: 503, headers: { 'retry-after': '10' } }
        )
    )
    const call = {
      tenantId,
      callerKey: 'held-group',
      purpose: 'label' as const,
      budgetGroup,
      request
    }
    const result = await runAi(call, { ledger, env, fetch })
    const held = [...ledger.reservations.values()][0]!
    expect(result).toMatchObject({
      ok: false,
      billing: 'unknown',
      reservedMicro: held.estimateMicro,
      settled: false
    })
    expect(held.actualMicro).toBeNull()
    expect(settle).not.toHaveBeenCalled()
    // Other saved work consumes the remainder; the unknown hold still counts.
    expect(
      await ledger.reserve({
        tenantId,
        operationId: 'other-saved-work',
        feature: 'copy',
        estimateMicro: 1_000_000 - held.estimateMicro,
        budgetGroup
      })
    ).toMatchObject({ ok: true })
    expect(await runAi(call, { ledger, env, fetch })).toEqual({
      ok: false,
      code: 'cap_reached'
    })
    expect(fetch).toHaveBeenCalledOnce()
  })
  it('refuses a Pro request outside its verified short-context price tier before dispatch', async () => {
    const ledger = new InMemoryBudgetLedger(5_000_000)
    const fetch = vi.fn()
    const result = await runAi(
      {
        tenantId,
        callerKey: 'long-pro',
        purpose: 'plan',
        budgetGroup,
        request: { ...request, user: 'A'.repeat(200_000) }
      },
      {
        ledger,
        env: {
          GEMINI_API_KEY: 'test-key',
          GEMINI_PLAN_MODEL: 'gemini-2.5-pro'
        } as unknown as NodeJS.ProcessEnv,
        fetch
      }
    )
    expect(result).toMatchObject({
      ok: false,
      code: 'rejected_request',
      diagnostic: 'context_limit'
    })
    expect(fetch).not.toHaveBeenCalled()
    expect(ledger.reservations.size).toBe(0)
  })
  it('never clips unexpected actual usage and blocks later calls when the durable group is exhausted', async () => {
    const ledger = new InMemoryBudgetLedger(5_000_000)
    const settle = vi.spyOn(ledger, 'settle')
    const fetch = vi.fn(async () => response(20_000_000))
    const first = await runAi(
      {
        tenantId,
        callerKey: 'overrun',
        purpose: 'label',
        budgetGroup,
        request
      },
      { ledger, env, fetch }
    )
    expect(first).toMatchObject({ ok: true, costMicro: 2_000_008 })
    expect(settle).toHaveBeenCalledWith(
      expect.objectContaining({ actualMicro: 2_000_008 })
    )
    const second = await runAi(
      {
        tenantId,
        callerKey: 'after-overrun',
        purpose: 'label',
        budgetGroup,
        request
      },
      { ledger, env, fetch }
    )
    expect(second).toEqual({ ok: false, code: 'cap_reached' })
    expect(fetch).toHaveBeenCalledTimes(1)
  })
})
