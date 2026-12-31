import { describe, expect, it } from 'vitest'
import { noTone, toneScales, toneSteps, toneWords } from './tone'

describe('the tone sliders in words (UI-BRAND-12)', () => {
  it('says only what he set', () => {
    expect(toneWords(noTone)).toBeNull()
    expect(toneWords(null)).toBeNull()
    expect(toneWords({ formality: 1, energy: null, warmth: 4 })).toBe(
      'very casual, warm'
    )
  })
  it('has a word for every step', () => {
    for (const { words } of toneScales)
      expect(new Set(words).size).toBe(toneSteps.length)
  })
})
