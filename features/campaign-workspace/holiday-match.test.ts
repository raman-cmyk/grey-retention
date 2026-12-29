import { describe, expect, it } from 'vitest'
import { platformHolidays } from '@/features/holidays/platform'
import {
  holidayRank,
  holidayTerms,
  mentions,
  termFilter
} from './holiday-match'

describe('matching emails to a holiday', () => {
  it('reads both days of a holiday and either apostrophe as one holiday', () => {
    const eve = holidayTerms('New Year’s Eve')
    expect(eve).toEqual(['new year'])
    expect(holidayRank(eve, "Your New Year's sale is here")).toBe(2)
    expect(holidayRank(eve, 'New arrivals this week')).toBe(0)
    const mother = holidayTerms('Mother’s Day (many countries)')
    for (const subject of ["Mother's Day gifts", 'MOTHER’S DAY', 'Mothers Day'])
      expect(holidayRank(mother, subject)).toBe(2)
    expect(holidayRank(mother, 'A gift for every mother')).toBe(0)
  })
  it('never takes a common phrase or part of a word for the holiday', () => {
    const shipping = holidayTerms('Free Shipping Day')
    expect(holidayRank(shipping, 'Free shipping on all orders')).toBe(0)
    expect(holidayRank(shipping, 'It is Free Shipping Day')).toBe(2)
    expect(mentions(holidayTerms('Easter'), 'Northeastern boots')).toBe(false)
    expect(
      mentions(holidayTerms('Easter'), 'Ends at 11:59pm Eastern Time')
    ).toBe(false)
    expect(mentions(holidayTerms('Holi'), 'Our holiday sale')).toBe(false)
    expect(
      mentions(holidayTerms('New Year’s Eve'), 'Happy Lunar New Year')
    ).toBe(false)
  })
  it('reads the usual spellings of one name', () => {
    for (const [name, subject] of [
      ['Presidents’ Day', 'Presidents Day Sale'],
      ['Presidents’ Day', "President's Day Sale"],
      ['St. Patrick’s Day', "St Patrick's Day"],
      ['St. Patrick’s Day', 'St. Patricks Day'],
      ['Veterans Day', 'Veteran’s Day'],
      ['Valentine’s Day', 'Be my Valentine']
    ] as const)
      expect(holidayRank(holidayTerms(name), subject), subject).toBe(2)
  })
  it('keeps the 4th of July to the United States', () => {
    const july = 'Our 4th of July sale'
    const name = 'Independence Day'
    expect(holidayRank(holidayTerms(name, '2027-07-04'), july)).toBe(2)
    expect(holidayRank(holidayTerms(name, '2027-08-15'), july)).toBe(0)
  })
  it('puts a subject before the opening words and ignores the small print', () => {
    const terms = holidayTerms('Christmas Eve')
    expect(holidayRank(terms, 'Last orders', 'Order for Christmas')).toBe(1)
    expect(
      holidayRank(terms, 'Boots', `${'x '.repeat(1200)} christmas returns`)
    ).toBe(0)
  })
  it('covers every date on one day and gives each platform holiday a term', () => {
    expect(holidayTerms('Christmas Day, Hanukkah begins')).toEqual([
      'christmas',
      'xmas',
      'hanukkah',
      'chanukah'
    ])
    for (const { name } of platformHolidays({
      country: 'US',
      from: '2026-01-01',
      days: 365
    }))
      expect(holidayRank(holidayTerms(name), name), name).toBe(2)
  })
  it('keeps an owner’s own name from changing the database filter', () => {
    const terms = holidayTerms('Sale"),id.eq.(1)%, !!')
    expect(terms).toEqual(['sale', 'ideq'])
    expect(holidayTerms('!!, 🎉')).toEqual([])
    expect(holidayRank(holidayTerms('春节'), '春节快乐')).toBe(2)
    // One quoted value, whatever is inside.
    expect(termFilter(terms, 'subject')).toMatch(/^subject\.imatch\."[^"\\]*"$/)
  })
})
