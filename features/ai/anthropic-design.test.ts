// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
import { runAi } from './run'
import { cloneDesignProvider } from '@/features/figma-design/clone-design-provider'

const env: NodeJS.ProcessEnv = {
  NODE_ENV: 'test',
  AI_V2_PROVIDER: 'anthropic',
  ANTHROPIC_API_KEY: 'test-credential',
  GEMINI_API_KEY: 'must-not-be-used'
}
const input = {
  tenantId: '00000000-0000-4000-8000-000000000101',
  callerKey: 'figma-clone:example',
  budgetGroup: {
    kind: 'reference-email' as const,
    id: '00000000-0000-4000-8000-000000000102'
  },
  purpose: 'plan' as const,
  request: {
    system: 'Use the measured reference composition.',
    user: 'Design one section.',
    maxOutputTokens: 256,
    temperature: 0,
    responseKind: 'json' as const,
    schema: { name: 'measured_plan', definition: { type: 'object' } },
    images: [
      { mediaType: 'image/png' as const, base64: 'iVBORw0KGgoAAAANSUhEUg==' }
    ]
  }
}
const response = (stop_reason = 'end_turn') =>
  Response.json({
    id: 'msg_example',
    model: 'claude-opus-5-5',
    stop_reason,
    content: [
      { type: 'thinking' },
      { type: 'text', text: '{"section":"header"}' }
    ],
    usage: {
      input_tokens: 900,
      output_tokens: 21,
      cache_read_input_tokens: 100
    }
  })

function ledger() {
  return {
    reserve: vi
      .fn()
      .mockResolvedValue({ ok: true, reservationId: 'reservation' }),
    settle: vi.fn().mockResolvedValue(undefined)
  }
}

describe('Claude reference design dispatch', () => {
  it('keeps existing Gemini jobs pinned and uses Claude only for Claude jobs', () => {
    expect(cloneDesignProvider({})).toBe('gemini')
    expect(cloneDesignProvider({ cloneDesignProvider: 'anthropic' })).toBe(
      'anthropic'
    )
    expect(() =>
      cloneDesignProvider({ cloneDesignProvider: 'other' })
    ).toThrow()
  })

  it('passes the image and schema to Claude only after reserving the design budget', async () => {
    const budget = ledger()
    const fetch = vi.fn<typeof globalThis.fetch>(async (url, init) => {
      expect(budget.reserve).toHaveBeenCalledWith(
        expect.objectContaining({
          budgetGroup: input.budgetGroup,
          estimateMicro: expect.any(Number)
        })
      )
      expect(url).toBe('https://api.anthropic.com/v1/messages')
      expect(new Headers(init?.headers).get('x-api-key')).toBe(
        env.ANTHROPIC_API_KEY
      )
      const body = JSON.parse(String(init?.body))
      expect(body.system).toContain('{"type":"object"}')
      expect(body.max_tokens).toBe(256)
      expect(body).not.toHaveProperty('temperature')
      expect(body.messages[0].content[1]).toMatchObject({
        type: 'image',
        source: {
          type: 'base64',
          media_type: 'image/png',
          data: input.request.images[0].base64
        }
      })
      return response()
    })
    const result = await runAi(input, { ledger: budget, env, fetch })
    expect(result).toMatchObject({
      ok: true,
      content: { section: 'header' },
      provider: 'anthropic',
      costMicro: 4040,
      settled: true
    })
    expect(budget.settle).toHaveBeenCalledWith(
      expect.objectContaining({
        actualMicro: 4040,
        budgetGroup: input.budgetGroup,
        report: expect.objectContaining({
          provider: 'anthropic',
          inputTokens: 1000,
          cachedInputTokens: 100
        })
      })
    )
  })

  it('stays offline when the budget refuses the request or the Claude key is missing', async () => {
    const budget = ledger()
    budget.reserve.mockResolvedValue({ ok: false, code: 'cap_reached' })
    const fetch = vi.fn<typeof globalThis.fetch>()
    expect(await runAi(input, { ledger: budget, env, fetch })).toEqual({
      ok: false,
      code: 'cap_reached'
    })
    budget.reserve.mockClear()
    expect(
      await runAi(input, {
        ledger: budget,
        env: { ...env, ANTHROPIC_API_KEY: '' },
        fetch
      })
    ).toEqual({ ok: false, code: 'setup_required' })
    expect(budget.reserve).not.toHaveBeenCalled()
    expect(fetch).not.toHaveBeenCalled()
  })

  it('settles a truncated reply with usage and preserves the hold after an uncertain dispatch', async () => {
    const budget = ledger()
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(response('max_tokens'))
      .mockRejectedValueOnce(new Error('connection lost'))
    expect(await runAi(input, { ledger: budget, env, fetch })).toMatchObject({
      ok: false,
      code: 'incomplete',
      billing: 'usage',
      costMicro: 4040,
      settled: true
    })
    expect(await runAi(input, { ledger: budget, env, fetch })).toMatchObject({
      ok: false,
      code: 'unavailable',
      billing: 'unknown',
      reservedMicro: expect.any(Number),
      settled: false
    })
    expect(budget.settle).toHaveBeenCalledTimes(1)
    expect(fetch).toHaveBeenCalledTimes(2)
  })
})

it('prices mapping preparation at Sonnet rates and reserves no up-front thinking for it', async () => {
  const budget = ledger()
  const fetch = vi.fn<typeof globalThis.fetch>(async (_url, init) => {
    const sent = JSON.parse(String(init?.body))
    expect(sent.model).toBe('claude-sonnet-5-5')
    expect(sent.thinking).toEqual({ type: 'between_tools' })
    return Response.json({ ...(await response().json()), model: sent.model })
  })
  expect(
    await runAi(input, { ledger: budget, env, fetch, claudePreparation: true })
  ).toMatchObject({
    ok: true,
    model: 'claude-sonnet-5-5',
    costMicro: 2030,
    settled: true
  })
})
