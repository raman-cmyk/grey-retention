import { describe, expect, it } from 'vitest'
import { dateOffer, dateOfferLabel, type DateHeard } from './date-offer'

const today = '2026-12-30'
const heard = (over: Partial<NonNullable<DateHeard>> = {}) => ({
  name: 'Brand anniversary',
  date: '2027-03-14',
  every_year: true,
  ...over
})
const offer = (
  text: string | string[],
  over: Partial<NonNullable<DateHeard>> = {},
  relative: string[] = []
) =>
  dateOffer(heard(over), {
    messages: Array.isArray(text) ? text : [text],
    today,
    relative
  })

describe('a day he names, offered for Holidays (GROS-SMART-008)', () => {
  it.each([
    'Our anniversary is 14 March, remember that',
    'our anniversary is on March 14th',
    'Anniversary: Mar 14',
    'the 14th of March is our anniversary',
    'our anniversary is 14/3',
    'our anniversary is 3/14',
    'our anniversary is 14.03.2019',
    'anniversary 2019-03-14',
    'our anniversary runs 14 to 16 March'
  ])('hears “%s”', (text) => {
    expect(offer(text)).toEqual({
      name: 'Brand anniversary',
      date: '2027-03-14',
      everyYear: true
    })
  })

  it.each([
    ['Notre anniversaire est le 14 mars', 'Anniversaire de la marque'],
    ['Nuestro aniversario es el 14 de marzo', 'Aniversario'],
    ['Unser Jubiläum ist am 14. März', 'Jubiläum'],
    ['हमारी सालगिरह 14 मार्च को है', 'सालगिरह']
  ])('hears it in his language: “%s”', (text, name) => {
    expect(offer(text, { name })).toMatchObject({ name, date: '2027-03-14' })
  })

  it('keeps nothing he did not write', () => {
    for (const text of [
      'When is our anniversary?',
      'Our anniversary is in March',
      'Our anniversary is 15 March',
      '14% off in March for our anniversary',
      'our anniversary: $14 March candles',
      'Our anniversary is 114 March road',
      'We open a fair stand on 14 March'
    ])
      expect(offer(text), text).toBeNull()
    expect(dateOffer(null, { messages: ['14 March'], today })).toBeNull()
    expect(offer('our anniversary is 14 March', { date: 'soon' })).toBeNull()
    expect(offer('our anniversary is 14 March', { name: ' ' })).toBeNull()
  })

  it('a month in the name is not what ties the day to it', () => {
    const over = { name: 'March event' }
    expect(offer('The parcel comes 14 March', over)).toBeNull()
    expect(offer('Our event is 14 March', over)).not.toBeNull()
  })

  it('takes the day and the name from messages next to each other', () => {
    expect(offer(['Remember our anniversary', 'it is 14 March'])).not.toBeNull()
    expect(
      offer(['Remember our anniversary', 'How are sales?', 'ship on 14 March'])
    ).toBeNull()
  })

  it('a day that comes once needs the right year and must be ahead', () => {
    const launch = { name: 'Candle launch', every_year: false }
    const once = (text: string, date: string) =>
      offer(text, { ...launch, date })
    expect(once('The candle launch is 8 January', '2027-01-08')).toEqual({
      name: 'Candle launch',
      date: '2027-01-08',
      everyYear: false
    })
    expect(once('The candle launch is 8 January', '2028-01-08')).toBeNull()
    expect(
      once('The candle launch is 8 January 2028', '2028-01-08')
    ).not.toBeNull()
    expect(once('The candle launch is 8 January 2028', '2027-01-08')).toBeNull()
    expect(
      once('The candle launch was 8 January 2026', '2026-01-08')
    ).toBeNull()
    expect(once('The candle launch is 30 December', '2026-12-30')).toBeNull()
  })

  it('“next Friday” counts only in the message he sent now', () => {
    const launch = {
      name: 'Candle launch',
      every_year: false,
      date: '2027-01-08'
    }
    const text = 'We launch the candle next Friday'
    expect(offer(text, launch, ['2027-01-08'])).not.toBeNull()
    expect(offer(text, launch, ['2027-01-01'])).toBeNull()
    // Said days ago: the worker counts no days from an older message.
    expect(offer([text, 'thanks'], launch)).toBeNull()
  })

  it('days he is closed are never a day to email about', () => {
    for (const text of [
      'We are closed 14 March for our anniversary',
      'anniversary 14 March, no emails that day please',
      'On vacation from 14 March, our anniversary'
    ])
      expect(offer(text), text).toBeNull()
    expect(
      offer('14 March closed', { name: 'Shop closed', every_year: false })
    ).toBeNull()
  })

  it('29 February each year is left to him', () => {
    expect(
      offer('our anniversary is 29 February', { date: '2028-02-29' })
    ).toBeNull()
  })

  it('the button says all that is saved', () => {
    expect(
      dateOfferLabel({
        name: 'Brand anniversary',
        date: '2027-03-14',
        everyYear: true
      })
    ).toBe('Add to Holidays: Brand anniversary, 14 March, every year')
    expect(
      dateOfferLabel({
        name: 'Candle launch',
        date: '2027-01-08',
        everyYear: false
      })
    ).toBe('Add to Holidays: Candle launch, Fri 8 January 2027')
  })
})
