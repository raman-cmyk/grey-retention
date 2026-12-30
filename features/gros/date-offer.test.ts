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

  it('a number is not a day (GROS-SMART-010)', () => {
    const once = (text: string, name: string, date: string) =>
      offer(text, { name, date, every_year: false })
    for (const [text, name, date] of [
      ['Our fair is in May, we have 15 seats', 'Fair', '2027-05-01'],
      ['We have 12 products for our launch', 'Launch', '2027-02-01'],
      ['Our launch sold 143 candles', 'Launch', '2027-03-14'],
      ['The launch candle weighs 14.3 kg', 'Launch', '2027-03-14'],
      ['Our launch costs 14.3% more', 'Launch', '2027-03-14']
    ] as const)
      expect(once(text, name, date), text).toBeNull()
    expect(
      offer('Our anniversary is in January, we turn 11', { date: '2027-01-01' })
    ).toBeNull()
  })

  it.each([
    'Unser Jubiläum, our anniversary, ist am 14. 3. 2019',
    'our anniversary is 14.3.',
    'our anniversary: 14.3.19',
    'our anniversary is 2019/03/14',
    'our anniversary is 14-Mar-2019',
    'our anniversary is den 14:e mars',
    'our anniversary is 14° marzo',
    'our anniversary is 14 and 15 March',
    'our anniversary is 14, 15 and 16 March',
    'our anniversary is 14 & 15 March',
    'our anniversary is March 14 and 15',
    'anniversary les 14 et 15 mars'
  ])('hears “%s” too', (text) => {
    expect(offer(text)).not.toBeNull()
  })

  it('hears the first of a month in words', () => {
    for (const text of [
      'Our anniversary is the first of May',
      'our anniversary is 1° maggio',
      'our anniversary, le premier mai'
    ])
      expect(offer(text, { date: '2027-05-01' }), text).not.toBeNull()
    expect(
      offer('Our first May candle, an anniversary', { date: '2027-05-01' })
    ).toBeNull()
  })

  it('the page Holidays, and being closed another day, take nothing away', () => {
    for (const text of [
      'Our anniversary is 14 March, put it on Holidays',
      'Our anniversary is 14 March. The shop is closed on Sundays.',
      'Notre anniversaire, anniversary, est le 14 mars. Notre boutique est fermée le dimanche',
      "Don't forget to send an email on 14 March, our anniversary"
    ])
      expect(offer(text), text).not.toBeNull()
    for (const [text, name] of [
      ['Our closing sale is 14 March', 'Closing sale'],
      ['Our vacation collection launches 14 March', 'Vacation collection']
    ] as const)
      expect(offer(text, { name, every_year: false }), text).not.toBeNull()
  })

  it('a day he is away or wants no email is never offered', () => {
    for (const text of [
      "We don't send on 14 March, it is our anniversary",
      "Don't email anyone on 14 March, our anniversary",
      'We are away 14 March for our anniversary',
      'We are on holiday 14 March, our anniversary',
      'Our anniversary is 14 March. No emails that day please.',
      'Our anniversary is 14 March. We are closed then.',
      'Anniversary: am 14. 3. ist geschlossen',
      ['We will be closed for our anniversary', '14 March'],
      ['Our anniversary is 14 March', 'please no emails that day']
    ])
      expect(offer(text), String(text)).toBeNull()
  })

  it('the year counts only next to the day, or when it is still ahead', () => {
    const once = (text: string, name: string, date: string) =>
      offer(text, { name, date, every_year: false })
    expect(
      once(
        'Our 2026 winter collection launches 8 January',
        'Winter collection',
        '2027-01-08'
      )
    ).not.toBeNull()
    const launch = (text: string, date: string) =>
      once(text, 'Candle launch', date)
    for (const text of [
      'We launch 2000 candles on 14 March',
      'We launch the candle on 14 March, we started in 2019 with one'
    ])
      expect(launch(text, '2027-03-14'), text).not.toBeNull()
    for (const text of [
      'The candle launch is 14/3/28',
      "The candle launch is 14 March '28",
      'The candle launch is March 14th, 2028',
      'In 2028 we launch the candle, on 14 March'
    ]) {
      expect(launch(text, '2028-03-14'), text).not.toBeNull()
      expect(launch(text, '2027-03-14'), text).toBeNull()
    }
  })

  it('a yearly day may be told as “tomorrow”', () => {
    const over = { date: '2026-12-31' }
    const text = 'Our anniversary is tomorrow, remember it every year'
    expect(offer(text, over, ['2026-12-31'])).toEqual({
      name: 'Brand anniversary',
      date: '2026-12-31',
      everyYear: true
    })
    expect(offer(text, over)).toBeNull()
  })

  it('“our” does not tie a name to a day', () => {
    expect(
      offer(
        [
          'Remember our summer party',
          'How are sales?',
          'our parcel comes 14 March'
        ],
        { name: 'Our summer party', every_year: false }
      )
    ).toBeNull()
  })

  it('stays quick on a long message', () => {
    const long = '14, 15, 16, 14 14. 14- march 14 '.repeat(160)
    const start = performance.now()
    offer(Array.from({ length: 16 }, () => long))
    expect(performance.now() - start).toBeLessThan(2_000)
  })
})
