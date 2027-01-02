import { describe, expect, it } from 'vitest'
import { comingWeeks } from './weeks'
import type { UpcomingView } from './view'

const row = (key: string, date: string | null) =>
  ({ key, date }) as unknown as UpcomingView

describe('comingWeeks', () => {
  it('starts weeks on Monday and names the near ones', () => {
    // 2 January 2027 is a Saturday.
    const weeks = comingWeeks(
      [
        row('sun', '2027-01-03'),
        row('mon', '2027-01-04'),
        row('sun2', '2027-01-10'),
        row('later', '2027-01-29'),
        row('none', null)
      ],
      '2027-01-02'
    )
    expect(weeks.map((w) => [w.label, w.rows.map((r) => r.key)])).toEqual([
      ['This week', ['sun']],
      ['Next week', ['mon', 'sun2']],
      ['Jan 25 to Jan 31', ['later']],
      ['No day yet', ['none']]
    ])
  })
})
