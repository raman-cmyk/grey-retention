// @vitest-environment node
import { it, expect, vi } from 'vitest'
vi.mock('server-only', () => ({}))
import { z } from 'zod'
import { recoverCloneAgent } from './clone-agent-recovery'
import type { FigmaJob } from './jobs'
const job = { tenant_id: '11111111-1111-4111-8111-111111111111' } as FigmaJob,
  agent = {
    name: 'registered-agent',
    version: '1',
    output: z.object({ value: z.number() })
  }
function db(rows: unknown[]) {
  const q = {
    select: () => q,
    eq: () => q,
    order: () => q,
    limit: async () => ({ data: rows, error: null })
  }
  return { from: () => q } as never
}
const unbilled = {
  verdict: 'failed',
  detail: 'cap_reached',
  provider: null,
  cost_micro: 0,
  output: null
}
it('resumes only a proven pre-dispatch budget rejection, through a fresh normal metered execution', async () => {
  const execute = vi.fn(async () => ({ value: 1 }))
  expect(
    await recoverCloneAgent(
      db([unbilled]),
      job,
      agent,
      'same-caller',
      'gemini',
      execute
    )
  ).toEqual({ value: 1 })
  expect(execute).toHaveBeenCalledTimes(1)
})
it('recovers one saved success without repeating its provider call', async () => {
  const execute = vi.fn(async () => ({ value: 2 }))
  expect(
    await recoverCloneAgent(
      db([
        {
          verdict: 'ok',
          provider: 'gemini',
          output: { value: 1 },
          cost_micro: 100
        },
        unbilled
      ]),
      job,
      agent,
      'same-caller',
      'gemini',
      execute
    )
  ).toEqual({ value: 1 })
  expect(execute).not.toHaveBeenCalled()
})
it('stops on unknown dispatch, ambiguous successes, absent receipts and repeated budget failures', async () => {
  const execute = vi.fn(async () => ({ value: 1 })),
    ok = {
      verdict: 'ok',
      provider: 'gemini',
      output: { value: 1 },
      cost_micro: 100
    }
  for (const rows of [
    [],
    [
      {
        verdict: 'failed',
        provider: 'gemini',
        detail: 'timeout',
        cost_micro: 100
      }
    ],
    [ok, ok],
    [unbilled, unbilled, unbilled]
  ])
    expect(
      await recoverCloneAgent(
        db(rows),
        job,
        agent,
        'same-caller',
        'gemini',
        execute
      )
    ).toBeNull()
  expect(execute).not.toHaveBeenCalled()
})

it('only offers the compact recovery for one confirmed Opus truncation', async () => {
  const execute = vi.fn(async () => ({ value: 2 }))
  const compact = vi.fn(async () => ({ value: 1 }))
  const truncated = {
    provider: 'anthropic',
    model: 'claude-opus-5-5',
    verdict: 'failed',
    detail: 'incomplete:billing_usage',
    cost_micro: 369956
  }
  for (const rows of [
    [{ ...truncated, detail: 'timeout:billing_unknown' }],
    [{ ...truncated, model: 'claude-sonnet-5-5' }],
    [truncated, truncated]
  ])
    expect(
      await recoverCloneAgent(
        db(rows),
        job,
        agent,
        'test',
        'anthropic',
        execute,
        compact
      )
    ).toBeNull()
  expect(
    await recoverCloneAgent(
      db([truncated]),
      job,
      agent,
      'test',
      'anthropic',
      execute,
      compact
    )
  ).toEqual({ value: 1 })
  expect(compact).toHaveBeenCalledOnce()
  expect(execute).not.toHaveBeenCalled()
})
