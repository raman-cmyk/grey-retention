import { describe, expect, it } from 'vitest'
import { mixCounts, mixKinds, mixPresets, mixStep, mixWords } from './month-mix'
import { maxPlanCampaigns } from './contracts'

const sum = (mix: Record<string, number>) =>
  Object.values(mix).reduce((a, b) => a + b, 0)

describe('the mix of a month (CAMP-MONTH-001)', () => {
  it('always adds up to the number of emails', () => {
    for (const { mix } of mixPresets) {
      expect(sum(mix)).toBe(100)
      for (let total = 0; total <= maxPlanCampaigns; total++)
        expect(sum(mixCounts(mix, total))).toBe(total)
    }
  })

  it('moves one email between kinds, for every preset and number', () => {
    for (const { mix } of mixPresets)
      for (let total = 1; total <= maxPlanCampaigns; total++)
        for (const kind of mixKinds)
          for (const by of [1, -1] as const) {
            const before = mixCounts(mix, total)
            const next = mixStep(mix, total, kind, by)
            if (!next) continue
            const after = mixCounts(next, total)
            expect(sum(after)).toBe(total)
            expect(after[kind]).toBe(before[kind] + by)
            expect(Math.min(...Object.values(after))).toBeGreaterThanOrEqual(0)
          }
  })

  it('stops at none and at all', () => {
    const all = { sales: 100, education: 0, story: 0 }
    expect(mixStep(all, 8, 'sales', 1)).toBeNull()
    expect(mixStep(all, 8, 'education', -1)).toBeNull()
    expect(mixStep(all, 0, 'sales', -1)).toBeNull()
  })

  it('says it in words, without the kinds at zero', () => {
    expect(mixWords({ sales: 7, education: 0, story: 1 })).toBe(
      '7 sales · 1 brand story'
    )
  })
})
