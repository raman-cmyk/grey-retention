import { describe, expect, it } from 'vitest'
import { monthEmailCount, monthPlanningRange } from './month-planning'

describe('CAMP-MONTH-002: the selected planning period', () => {
  it.each([
    ['2027-02', 28, 16, 20],
    ['2028-02', 29, 17, 21],
    ['2027-04', 30, 17, 21],
    ['2027-01', 31, 18, 22]
  ])('counts four and five a week across %s', (month, days, four, five) => {
    const period = monthPlanningRange(month, '2026-12-15')
    expect(period.days).toBe(days)
    expect(period.from).toBe(month + '-01')
    expect(monthEmailCount(4, period.days)).toBe(four)
    expect(monthEmailCount(5, period.days)).toBe(five)
  })

  it('plans only future days in the current month', () => {
    expect(monthPlanningRange('2027-01', '2027-01-20')).toEqual({
      from: '2027-01-21',
      end: '2027-01-31',
      days: 11
    })
    expect(monthEmailCount(5, 11)).toBe(8)
  })

  it('handles the last day, past months, leap days and year boundaries', () => {
    expect(monthPlanningRange('2027-01', '2027-01-31').days).toBe(0)
    expect(monthPlanningRange('2027-01', '2027-02-01').days).toBe(0)
    expect(monthPlanningRange('2028-02', '2028-02-28')).toEqual({
      from: '2028-02-29',
      end: '2028-02-29',
      days: 1
    })
    expect(monthPlanningRange('2027-01', '2026-12-31').days).toBe(31)
    expect(monthEmailCount(5, 0)).toBe(0)
    expect(monthEmailCount(1, 1)).toBe(1)
  })
})
