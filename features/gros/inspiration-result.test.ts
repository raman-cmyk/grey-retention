// @vitest-environment node
import { describe, expect, it } from 'vitest'
import {
  inspirationBudget,
  inspirationResult,
  type BrandBreakdownRow
} from './inspiration-result'

const topics = ['cadence', 'offers', 'angles', 'design', 'repeats', 'takeaway']
/** A brand with the longest breakdown the schema allows (320 per sentence). */
function brand(index: number): BrandBreakdownRow {
  return {
    brand: `Brand ${index}`,
    website: `brand${index}.example`,
    breakdown: {
      writtenBy: index % 2 ? 'ai' : 'facts',
      emailsRead: 20,
      lastDays: 30,
      writtenAt: '2026-12-07T10:00:00Z',
      headline: 'h'.repeat(320),
      points: topics.map((topic) => ({ topic, text: 'x'.repeat(320) }))
    }
  }
}
const subjects = Array.from({ length: 20 }, (_, i) => ({
  id: `00000000-0000-4000-8000-0000000000${String(i).padStart(2, '0')}`,
  subject: 's'.repeat(80)
}))

describe('GROS inspiration tool result (INS-BRK-001)', () => {
  it('returns everything when it fits', () => {
    const got = inspirationResult(subjects.slice(0, 3), [brand(1)], null)
    expect(got.items).toHaveLength(3)
    expect(got.brands).toEqual([brand(1)])
    expect(got).not.toHaveProperty('shortened')
  })

  it('stays under the tool cap with 10 longest breakdowns, keeping the brand asked about whole', () => {
    const brands = Array.from({ length: 10 }, (_, i) => brand(i + 1))
    const got = inspirationResult(
      subjects,
      brands,
      "Break down Brand 7's emails (brand7.example) for me"
    )
    expect(JSON.stringify(got).length).toBeLessThanOrEqual(inspirationBudget)
    const rows = got.brands as BrandBreakdownRow[]
    expect(rows[0]).toEqual(brand(7))
    expect(rows.slice(1).every((r) => r.breakdown?.points.length === 0)).toBe(
      true
    )
    expect('shortened' in got && got.shortened).toMatch(
      /Ask about one brand by name/
    )
    // Without a named brand it still fits: headlines only.
    const plain = inspirationResult(subjects, brands, 'What do they do?')
    expect(JSON.stringify(plain).length).toBeLessThanOrEqual(inspirationBudget)
    expect((plain.brands as BrandBreakdownRow[]).length).toBeGreaterThan(0)
  })

  it('marks a failed breakdown read instead of saying none, and keeps the subjects', () => {
    const got = inspirationResult(subjects.slice(0, 2), null, null)
    expect(got.items).toHaveLength(2)
    expect(got.brands).toEqual({
      error:
        'Brand breakdowns could not be read just now. Do not treat this as no breakdowns.'
    })
  })
})
