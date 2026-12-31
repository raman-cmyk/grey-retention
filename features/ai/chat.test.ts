// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import type { AiCall } from '@/features/agents/runtime'
import { claudeChatModel } from '@/lib/providers/anthropic'
import type { AiRunResult } from './run'
import { InMemoryBudgetLedger } from './budget-ledger'
import { chatAi, claudeChatEnv } from './chat'
import { fits } from './chat-rules'
import { aiSetup } from './setup'

vi.mock('server-only', () => ({}))
const env = (values: Record<string, string>) =>
  values as unknown as NodeJS.ProcessEnv
const ledger = {} as InMemoryBudgetLedger
const call: Parameters<AiCall>[0] = {
  tenantId: null,
  callerKey: 'flow-talk:1',
  purpose: 'copy',
  request: {
    system: 'rules',
    user: 'hello',
    maxOutputTokens: 10,
    temperature: 0,
    responseKind: 'json',
    reasoningEffort: 'medium',
    schema: { name: 's', definition: { type: 'object' } }
  }
}
const said = (content: unknown): AiRunResult => ({
  ok: true,
  content,
  provider: 'anthropic',
  model: 'm',
  costMicro: 1,
  inputTokens: 1,
  outputTokens: 1,
  settled: true
})
const failed = (code: 'timeout' | 'invalid_output' | 'cap_reached') =>
  ({ ok: false, code }) as AiRunResult
const check = fits(z.object({ reply: z.string() }))
const good = said({ reply: 'Yes.' })
const run = (
  ai: ReturnType<typeof vi.fn<AiCall>> | undefined,
  backup: ReturnType<typeof vi.fn<AiCall>>,
  extra: Partial<Parameters<typeof chatAi>[1]> = {}
) =>
  chatAi(call, {
    ledger,
    timeoutMs: 90_000,
    check,
    env: env({}),
    ...(ai ? { ai } : {}),
    backup,
    ...extra
  })

describe('one answer of GROS in a chat', () => {
  it('lets Claude answer, thinking, with the instructions kept for the next message', async () => {
    const ai = vi.fn<AiCall>(async () => good)
    const backup = vi.fn<AiCall>()
    expect(await run(ai, backup)).toBe(good)
    expect(ai.mock.calls[0]![0].request).toMatchObject({
      cacheSystem: true,
      reasoningEffort: 'medium'
    })
    expect(backup).not.toHaveBeenCalled()
  })
  it.each([
    ['an answer of another shape', said({ words: 'Yes.' }), 'reply'],
    ['no JSON', failed('invalid_output'), 'JSON']
  ])('asks once more after %s and says what was wrong', async (_, bad, why) => {
    const ai = vi.fn<AiCall>().mockResolvedValueOnce(bad)
    ai.mockResolvedValueOnce(good)
    const backup = vi.fn<AiCall>()
    expect(await run(ai, backup)).toBe(good)
    const second = ai.mock.calls[1]![0].request
    expect(second.user).toMatch(/^hello\n\nYour last answer/)
    expect(second.user).toContain(why)
    // The kept instructions must stay the same, or they are paid again.
    expect(second.system).toBe('rules')
    expect(backup).not.toHaveBeenCalled()
  })
  it.each(['timeout', 'cap_reached'] as const)(
    'uses the cheap model at once after %s',
    async (code) => {
      const ai = vi.fn<AiCall>(async () => failed(code))
      const backup = vi.fn<AiCall>(async () => good)
      expect(await run(ai, backup)).toBe(good)
      expect(ai).toHaveBeenCalledOnce()
      expect(backup.mock.calls[0]![0].request.reasoningEffort).toBe('low')
    }
  )
  it('says that the credits are used up when the cheap model does not fit either', async () => {
    const none = vi.fn<AiCall>(async () => failed('cap_reached'))
    expect(await run(none, none)).toMatchObject({ code: 'cap_reached' })
  })
  it('never shows the stand-in as an answer', async () => {
    const ai = vi.fn<AiCall>(async () => failed('timeout'))
    const backup = vi.fn<AiCall>(async () => ({
      ...(good as Extract<AiRunResult, { ok: true }>),
      provider: 'fake'
    }))
    expect(await run(ai, backup)).toMatchObject({ code: 'timeout' })
  })
  it('keeps to its time', async () => {
    let clock = 0
    const ai = vi.fn<AiCall>(async () => {
      clock += 80_000
      return said({})
    })
    const backup = vi.fn<AiCall>(async () => good)
    expect(await run(ai, backup, { now: () => clock })).toBe(good)
    expect(ai).toHaveBeenCalledOnce()
    const late = vi.fn<AiCall>(async () => {
      clock += 89_000
      return failed('timeout')
    })
    backup.mockClear()
    expect(await run(late, backup, { now: () => clock })).toMatchObject({
      code: 'timeout'
    })
    expect(backup).not.toHaveBeenCalled()
  })
  it('puts a large answer shape in the words for the backup, a small one not', async () => {
    const backup = vi.fn<AiCall>(async () => good)
    await run(undefined, backup)
    expect(backup.mock.calls[0]![0].request.schemaInPrompt).toBeUndefined()
    const large = {
      ...call,
      request: {
        ...call.request,
        schema: { name: 's', definition: { description: 'x'.repeat(7_000) } }
      }
    }
    await chatAi(large, { ledger, timeoutMs: 90_000, env: env({}), backup })
    expect(backup.mock.lastCall![0].request.schemaInPrompt).toBe(true)
  })
})

describe('which model talks', () => {
  it('is the thinking Claude with a key, and never by accident', () => {
    const on = claudeChatEnv(env({ ANTHROPIC_API_KEY: 'k' }))!
    expect(aiSetup('copy', on, 'chat')).toMatchObject({
      provider: 'anthropic',
      model: claudeChatModel
    })
    for (const off of [
      {},
      { ANTHROPIC_API_KEY: 'k', AI_DEFAULT_PROVIDER: 'fake' },
      { ANTHROPIC_API_KEY: 'k', GROS_DEEP_CHAT: 'OFF' }
    ] as Record<string, string>[])
      expect(claudeChatEnv(env(off))).toBeNull()
  })
})
