// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { assertQualityCoverage, sectionQuality } from './clone-quality'
import { metric, review, whole } from './clone-fixtures'
describe('native clone quality authority', () => {
  it('passes only complete measured and visually reviewed evidence', () => {
    expect(
      assertQualityCoverage(['s1'], [metric()], [review()], whole).pass
    ).toBe(true)
  })
  it.each([
    { detectionComplete: false },
    { textFitVerified: false },
    { maskedSsim: null },
    { maskedSsim: 0.84 },
    { maskShare: 1 },
    { matches: [] },
    { extra: ['invented-icon'] },
    { requiresEdge: true, edgeMaxDistance: null },
    { requiresEdge: true, edgeMaxDistance: 5 },
    { generatedProductIds: ['jar'], productIntegrity: [] },
    {
      generatedProductIds: ['jar'],
      productIntegrity: [{ elementId: 'jar', score: 0.94 }]
    }
  ])(
    'never lets a model PASS override missing or failed code evidence: %o',
    (patch) => {
      expect(sectionQuality({ ...metric(), ...patch }, review()).pass).toBe(
        false
      )
    }
  )
  it('refuses missing elements, displaced boxes and changed button corners', () => {
    for (const patch of [
      { rendered: null },
      { rendered: { x: 15, y: 10, width: 100, height: 30 } },
      { renderedRadius: 8 }
    ]) {
      const m = metric()
      Object.assign(m.matches[0], patch)
      expect(sectionQuality(m, review()).pass).toBe(false)
    }
  })
  it('requires exact section coverage including chrome, with no duplicates', () => {
    for (const ids of [
      ['s1', 'footer'],
      ['s1', 's1']
    ])
      expect(() =>
        assertQualityCoverage(ids, [metric()], [review()], whole)
      ).toThrow('coverage')
    expect(() =>
      assertQualityCoverage(['s1'], [metric(), metric()], [review()], whole)
    ).toThrow('coverage')
  })
  it('fails missing details and a whole-email mismatch even when local numbers pass', () => {
    const r = review()
    r.details[0].status = 'MISSING'
    expect(sectionQuality(metric(), r).pass).toBe(false)
    expect(
      assertQualityCoverage(['s1'], [metric()], [review()], {
        ...whole,
        sameDesign: 'NO'
      }).pass
    ).toBe(false)
  })
})
