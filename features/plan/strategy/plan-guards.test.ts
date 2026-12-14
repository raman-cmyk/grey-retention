import { describe, it, expect } from 'vitest'
import { planningViolations, localWeek } from './plan-guards'
describe('independent planning guards', () => {
  it('rejects excess discounts and distinct sitewide adjacency', () => {
    const c = {
      id: 'a',
      audienceId: 'one',
      plannedAt: '2027-03-08T10:00:00Z',
      discounted: true,
      sitewide: true,
      offerId: 'o'
    }
    expect(
      planningViolations(
        c,
        [{ ...c, id: 'b', plannedAt: '2027-03-09T10:00:00Z' }],
        'UTC'
      )
    ).toEqual(['discount_share', 'sitewide_spacing'])
  })
  it('caps each audience per local week', () => {
    const rows = [0, 1, 2].map((d) => ({
      id: String(d),
      audienceId: 'one',
      plannedAt: `2027-03-${String(8 + d).padStart(2, '0')}T10:00:00Z`,
      discounted: false,
      sitewide: false,
      offerId: null
    }))
    expect(
      planningViolations(rows[2]!, rows, 'UTC', {
        weeklyCap: 2,
        discountCap: 40,
        sitewideGap: 7
      })
    ).toEqual(['weekly_cadence'])
    expect(localWeek('2027-03-10T10:00:00Z', 'UTC')).toBe('2027-03-08')
    // Sunday night in Kathmandu is already Monday: a new local week.
    expect(localWeek('2027-03-07T20:00:00Z', 'Asia/Kathmandu')).toBe(
      '2027-03-08'
    )
  })
})
