import { describe, expect, it } from 'vitest'
import {
  autopilotFrom,
  blackoutsIn,
  noAutopilot,
  parseDates,
  rulesInWords
} from './rules'

describe('autopilot rules (AUD-AUTO-001)', () => {
  it('reads no row as off, and a stored row as the owner set it', () => {
    expect(autopilotFrom(null)).toEqual(noAutopilot)
    expect(
      autopilotFrom({
        enabled: true,
        paused_at: '2026-12-14T10:00:00Z',
        sends_per_week: 3,
        blackout_weekdays: [0, 6],
        blackout_dates: ['2026-12-25'],
        revision: 4
      })
    ).toEqual({
      enabled: true,
      paused: true,
      sendsPerWeek: 3,
      weekdays: [0, 6],
      dates: ['2026-12-25'],
      revision: 4
    })
    // Off is never "paused"; a wrong count is no count.
    expect(
      autopilotFrom({ enabled: false, paused_at: 'x', sends_per_week: 9 })
    ).toMatchObject({ paused: false, sendsPerWeek: null })
  })

  it('turns no-email weekdays and dates into the dates of a plan', () => {
    // 2026-12-14 is a Monday; Saturdays (6) are the 19th and 26th.
    expect(
      blackoutsIn(
        { weekdays: [6], dates: ['2026-12-25', '2027-02-01'] },
        '2026-12-14',
        15
      )
    ).toEqual(['2026-12-19', '2026-12-25', '2026-12-26'])
  })

  it('reads typed dates, and says plainly what is not a date', () => {
    expect(parseDates('2026-12-25, 2026-12-24\n2026-12-25')).toEqual({
      dates: ['2026-12-24', '2026-12-25']
    })
    expect(parseDates('')).toEqual({ dates: [] })
    expect(parseDates('25/12/2026')).toEqual({
      error: '“25/12/2026” is not a date. Write dates like 2026-12-25.'
    })
    expect(parseDates('2026-02-30')).toHaveProperty('error')
  })

  it('says the rules in one line', () => {
    expect(rulesInWords(noAutopilot)).toBe('your usual Klaviyo rhythm')
    expect(
      rulesInWords({
        ...noAutopilot,
        sendsPerWeek: 2,
        weekdays: [0],
        dates: ['2026-12-25']
      })
    ).toBe('2 emails a week · no emails on Sunday · 1 no-email date')
  })
})
