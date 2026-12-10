// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  estimatedGeminiInputTokens,
  geminiContextLimit,
  geminiCostCeilingMicro,
  geminiCostMicro,
  geminiEstimateMicro,
  geminiPriceVersion,
  imageTokenAllowance,
  protocolOverheadTokens
} from './gemini-pricing'

afterEach(() => vi.useRealTimers())

describe('verified Gemini standard pricing and conservative reservations', () => {
  it('settles 3.8 Flash at promotional rates through the final UTC millisecond of 2026', () => {
    const usage = { inputTokens: 1_000_000, outputTokens: 1_000_000 }
    expect(
      geminiCostMicro(
        'gemini-3.8-flash',
        usage,
        new Date('2026-12-31T23:59:59.999Z')
      )
    ).toBe(4_500_000)
    expect(
      geminiCostMicro(
        'gemini-3.8-flash',
        usage,
        new Date('2027-01-01T00:00:00.000Z')
      )
    ).toBe(9_000_000)
    expect(geminiCostCeilingMicro('gemini-3.8-flash', usage)).toBe(9_000_000)
  })
  it('uses the actual date for cached input and supports a captured request timestamp', () => {
    const usage = {
      inputTokens: 1_000_000,
      outputTokens: 0,
      cachedInputTokens: 1_000_000
    }
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2027-01-01T00:00:01Z'))
    expect(geminiCostMicro('gemini-3.8-flash', usage)).toBe(150_000)
    expect(
      geminiCostMicro(
        'gemini-3.8-flash',
        usage,
        Date.parse('2026-12-31T23:59:58Z')
      )
    ).toBe(75_000)
    expect(
      geminiCostMicro(
        'gemini-3.8-flash',
        { ...usage, cachedInputTokens: 2_000_000 },
        Date.parse('2026-12-10T00:00:00Z')
      )
    ).toBe(75_000)
  })
  it('keeps reservations at the ceiling even while actual usage receives the promotion', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-10T00:00:00Z'))
    const body = '{"system":"Brand data","user":"Rebuild the reference"}'
    const tokens = estimatedGeminiInputTokens('gemini-3.8-flash', body, 1)
    const estimate = geminiEstimateMicro('gemini-3.8-flash', body, 12000, 1)
    expect(estimate).toBe(
      geminiCostCeilingMicro('gemini-3.8-flash', {
        inputTokens: tokens,
        outputTokens: 12000
      })
    )
    expect(estimate).toBeGreaterThanOrEqual(
      geminiCostMicro('gemini-3.8-flash', {
        inputTokens: tokens,
        outputTokens: 12000
      }) *
        2 -
        1
    )
    vi.setSystemTime(new Date('2027-01-01T00:00:00Z'))
    expect(geminiEstimateMicro('gemini-3.8-flash', body, 12000, 1)).toBe(
      estimate
    )
  })
  it('does not apply the 3.8 promotion to other configured models or invalid dates', () => {
    expect(
      geminiCostMicro(
        'gemini-2.5-flash-lite',
        { inputTokens: 1_000_000, outputTokens: 1_000_000 },
        0
      )
    ).toBe(500_000)
    expect(
      geminiCostMicro(
        'gemini-3.5-flash-lite',
        { inputTokens: 1_000_000, outputTokens: 1_000_000 },
        0
      )
    ).toBe(2_800_000)
    expect(
      geminiCostMicro(
        'gemini-3.8-flash',
        { inputTokens: 1_000_000, outputTokens: 0 },
        Number.NaN
      )
    ).toBe(1_500_000)
  })
  it('preserves the existing 3.x allowance above all documented image resolution maxima', () => {
    expect(imageTokenAllowance).toBeGreaterThanOrEqual(2240)
    const body = 'Skin care ☀'
    expect(estimatedGeminiInputTokens('gemini-3.8-flash', body, 2)).toBe(
      Buffer.byteLength(body, 'utf8') +
        protocolOverheadTokens +
        2 * imageTokenAllowance
    )
    expect(estimatedGeminiInputTokens('gemini-3.5-flash-lite', body, 20)).toBe(
      Buffer.byteLength(body, 'utf8') +
        protocolOverheadTokens +
        20 * imageTokenAllowance
    )
  })
  it('does not certify dimension-unknown 2.5 visuals under the 8k assumption', () => {
    for (const model of [
      'gemini-2.5-pro',
      'gemini-2.5-flash',
      'gemini-2.5-flash-lite'
    ] as const) {
      expect(estimatedGeminiInputTokens(model, '{}', 1)).toBeGreaterThan(
        geminiContextLimit(model)
      )
      expect(estimatedGeminiInputTokens(model, '{}')).toBeLessThan(
        geminiContextLimit(model)
      )
    }
    expect(geminiContextLimit('gemini-2.5-pro')).toBe(200_000)
    expect(geminiContextLimit('gemini-3.8-flash')).toBe(1_048_576)
  })
})

describe('Gemini accounting price snapshots', () => {
  it('keeps the version aligned with the dispatch date and rounds a complete call up once', () => {
    const before = Date.parse('2026-12-31T23:59:59.999Z')
    const boundary = new Date('2027-01-01T00:00:00Z')
    expect(geminiPriceVersion('gemini-3.8-flash', before)).toBe(
      'gemini-standard-3.8-through-2026-12-31'
    )
    expect(geminiPriceVersion('gemini-3.8-flash', boundary)).toBe(
      'gemini-standard-3.8-from-2027-01-01'
    )
    expect(geminiPriceVersion('gemini-3.8-flash', Number.NaN)).toBe(
      'gemini-standard-3.8-from-2027-01-01'
    )
    expect(geminiPriceVersion('gemini-2.5-flash-lite', before)).toBe(
      'gemini-standard-2026-12-10'
    )
    const usage = { inputTokens: 1, outputTokens: 1, cachedInputTokens: 1 }
    expect(geminiCostMicro('gemini-3.8-flash', usage, before)).toBe(4)
    expect(geminiCostMicro('gemini-3.8-flash', usage, boundary)).toBe(8)
  })
})
