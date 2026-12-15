// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
import { isGeminiModel } from '@/lib/providers/gemini-pricing'
import { aiSetup, liveModel } from './setup'

const isAny = (m: string): m is string => typeof m === 'string'

describe('a shut-down default model is replaced (OPS-WATCH-001)', () => {
  it('swaps a model on and after its shutdown day for the named replacement', () => {
    expect(
      liveModel('gemini-2.5-flash-lite', isGeminiModel, '2026-11-26')
    ).toBe('gemini-3.5-flash-lite')
    expect(
      liveModel('gemini-2.5-flash-lite', isGeminiModel, '2027-01-01')
    ).toBe('gemini-3.5-flash-lite')
  })

  it('keeps it before the shutdown day', () => {
    expect(
      liveModel('gemini-2.5-flash-lite', isGeminiModel, '2026-11-25')
    ).toBe('gemini-2.5-flash-lite')
  })

  it('keeps a model with no recorded shutdown, and never swaps to an unpriced replacement', () => {
    expect(liveModel('gemini-3.5-flash-lite', isGeminiModel)).toBe(
      'gemini-3.5-flash-lite'
    )
    const none = (m: string): m is string => m === ''
    expect(liveModel('gemini-2.5-flash-lite', none, '2027-01-01')).toBe(
      'gemini-2.5-flash-lite'
    )
    expect(liveModel('not-a-model', isAny, '2027-01-01')).toBe('not-a-model')
  })

  it('keeps a model set explicitly in the environment (the watch reports it instead)', () => {
    expect(
      aiSetup('label', {
        GEMINI_API_KEY: 'test-key',
        GEMINI_LABEL_MODEL: 'gemini-2.5-flash-lite'
      } as unknown as NodeJS.ProcessEnv)
    ).toMatchObject({ provider: 'gemini', model: 'gemini-2.5-flash-lite' })
  })
})
