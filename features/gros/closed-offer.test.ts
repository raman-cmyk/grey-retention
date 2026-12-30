import { describe, expect, it } from 'vitest'
import {
  closedClash,
  closedHelp,
  closedOffer,
  closedOfferLabel,
  closedOfferSchema
} from './closed-offer'

// A Wednesday.
const today = '2026-12-30'
const offer = (
  messages: string | string[],
  from: string,
  to: string,
  day = today
) =>
  closedOffer(
    { from, to },
    { messages: [messages].flat(), today: day, now: true }
  )
const week = ['2027-01-03', '2027-01-10'] as const
const kept = { from: week[0], to: week[1] }

describe('days he is closed, from his own words', () => {
  it.each([
    'We are closed 3 to 10 January',
    'We’re closed from January 3 to 10',
    'closed January 3rd - 10th, 2027',
    'closed Jan 3–10',
    'No emails from the 3rd to the 10th of January please',
    'We are away 3 January until 10 January 2027',
    'We are closed from Sunday 3 January until Sunday 10 January, please plan around it',
    'closed from 3 January to the 10th',
    'closed 3 January up to and including 10 January',
    'closed 3/1 to 10/1',
    'closed 3/1-10/1',
    'closed 01/03/2027 - 01/10/2027',
    'closed 2027-01-03 to 2027-01-10',
    'pause all emails 3 to 10 Jan',
    'We close from 3 to 10 January',
    'The shop closes 3 January to 10 January',
    "I don't want any emails between 3 and 10 January",
    "Don't schedule anything 3 to 10 January",
    'We are off from 3 to 10 January',
    'Our vacation is 3 to 10 January',
    'We are not open 3 to 10 January',
    'We aren’t open 3 to 10 January',
    'closed 3rd-10th January inclusive',
    'Can you keep 3 to 10 January free?',
    'We are closed for the holidays. It is from 3 to 10 January.',
    'We are closed for one week from 3 January',
    'We are closed from 3 January, back on 11 January',
    'We are closed from 3 January and open again on Monday 11 January',
    'Wir haben vom 3. bis zum 10. Januar geschlossen',
    'Wir haben vom 3.1. bis 10.1. geschlossen',
    'Wir haben vom 3. bis 10.1. geschlossen',
    'Keine E-Mails vom 3. bis 10. Januar',
    'On est fermés du 3 au 10 janvier',
    'Nous fermons du 3 au 10 janvier',
    'On est en vacances du 3 au 10 janvier',
    'Cerrado del 3 al 10 de enero',
    'Sin correos del 3 al 10 de enero',
    'Siamo chiusi dal 3 al 10 gennaio',
    'We zijn gesloten van 3 tot en met 10 januari',
    'Geen e-mails van 3 tot 10 januari',
    'Fechado de 3 a 10 de janeiro'
  ])('%s', (text) => expect(offer(text, ...week)).toEqual(kept))

  it('takes the second stretch from a new message, never both as one', () => {
    const said = ['We are closed 3 to 5 January', 'and also 20 to 22 January']
    expect(offer(said, '2027-01-20', '2027-01-22')).toBeTruthy()
    expect(offer(said, '2027-01-03', '2027-01-05')).toBeTruthy()
    expect(offer(said, '2027-01-03', '2027-01-22')).toBeNull()
  })

  it('takes his answer to "which days?"', () => {
    expect(
      offer(['We are closed for our holiday', '3 to 10 January'], ...week)
    ).toEqual(kept)
    expect(
      offer(['closed from 3 January', 'until 10 January'], ...week)
    ).toEqual(kept)
  })

  it.each([
    ['No emails on 5 January', '2027-01-05', '2027-01-05'],
    ['No emails tomorrow', '2026-12-31', '2026-12-31'],
    ['No emails today and tomorrow', today, '2026-12-31'],
    ['closed on 5 and 6 January', '2027-01-05', '2027-01-06'],
    ['No emails next week', '2027-01-04', '2027-01-10'],
    ['We are closed next week', '2027-01-04', '2027-01-08'],
    ['closed this weekend', '2027-01-02', '2027-01-03'],
    ['closed from Monday to Friday', '2027-01-04', '2027-01-08'],
    ['We are closed next Monday to Friday', '2027-01-04', '2027-01-08'],
    ['closed from tomorrow until 10 January', '2026-12-31', '2027-01-10'],
    ['No emails for the next two weeks', today, '2027-01-12'],
    [
      'We’re shutting down for two weeks starting 4 January',
      '2027-01-04',
      '2027-01-17'
    ],
    ['closed the week of 4 January', '2027-01-04', '2027-01-10'],
    ['We are closed next month', '2027-01-01', '2027-01-31'],
    ['We are closed in August', '2027-08-01', '2027-08-31'],
    ['closed all of July and August', '2027-07-01', '2027-08-31'],
    ['We may be closed in May', '2027-05-01', '2027-05-31'],
    ['Geschlossen im August', '2027-08-01', '2027-08-31'],
    [
      'closed from 20 January to the end of February',
      '2027-01-20',
      '2027-02-28'
    ],
    ['We are closed until 10 January', today, '2027-01-10'],
    // It runs already.
    ['closed 28 December to 4 January', '2026-12-28', '2027-01-04'],
    ['closed from 1 March to 3 March 2027', '2027-03-01', '2027-03-03']
  ])('%s', (text, from, to) =>
    expect(offer(text, from, to)).toEqual({ from, to })
  )

  it('knows the days around Christmas', () => {
    const early = '2026-12-10'
    expect(
      offer(
        'We are closed between Christmas and New Year',
        '2026-12-25',
        '2027-01-01',
        early
      )
    ).toBeTruthy()
    expect(
      offer(
        'We are closed December 24, 25 and 26',
        '2026-12-24',
        '2026-12-26',
        early
      )
    ).toBeTruthy()
    const text = 'We are closed from 24 December and open again on 2 January'
    expect(offer(text, '2026-12-24', '2027-01-01', early)).toBeTruthy()
    // The day he is back is no closed day.
    expect(offer(text, '2026-12-24', '2027-01-02', early)).toBeNull()
  })

  it.each([
    // Two stretches are never one long one.
    [
      'We are closed 24, 25, 26 December and 1 January',
      '2026-12-24',
      '2027-01-01',
      '2026-12-10'
    ],
    [
      'We are closed 3 to 5 January and 20 to 22 January',
      '2027-01-03',
      '2027-01-22'
    ],
    ['We are closed on 5 January and 12 January', '2027-01-05', '2027-01-12'],
    ['No emails tomorrow and next Friday', '2026-12-31', '2027-01-08'],
    // Other days than he wrote.
    ['closed 3 to 10 January', '2027-01-03', '2027-01-12'],
    ['closed 3 to 10 January', '2027-01-02', '2027-01-10'],
    ['closed 3 to 10 January', '2027-01-03', '2027-01-03'],
    ['closed 3 to 10 January', '2027-01-10', '2027-01-10'],
    ['closed 3 to 10 January', '2028-01-03', '2028-01-10'],
    ['closed 3 to 10 January 2028', ...week],
    ['closed from 3 January until 10 January', today, '2027-01-10'],
    ['closed from tomorrow until 10 January', today, '2027-01-10'],
    ['closed from 3 January', ...week],
    // Closed is about something else.
    ['Our sale is 3 to 10 January', ...week],
    ['The shop is closed on Sundays. Our sale runs 3 to 10 January', ...week],
    ['We are not closed 3 to 10 January', ...week],
    ['We aren’t closed 3 to 10 January', ...week],
    ['We won’t be closed 3 to 10 January', ...week],
    ['We are open 3 to 10 January but closed 11 January', ...week],
    ['We are closed except 3 to 10 January', ...week],
    [
      'Only send emails 3 to 10 January, we are closed the rest of the month',
      ...week
    ],
    ['Are we closed 3 to 10 January?', ...week],
    ['When are we closed?', ...week],
    [
      'How many orders did we get when we were closed 3 to 10 January?',
      ...week
    ],
    ['Launch is 3 January, we are closed until 10 January', ...week],
    ['Our closing sale is 3 to 10 January', ...week],
    ['Our winter sale closes 10 January, it started 3 January', ...week],
    ['We are closed every Monday', '2027-01-04', '2027-01-04'],
    ['No emails about the August sale please', '2027-08-01', '2027-08-31'],
    ['We are closed a few days in August', '2027-08-01', '2027-08-31'],
    ['closed 5 August', '2027-08-01', '2027-08-31'],
    ['We may be closed for a while', '2027-05-01', '2027-05-31'],
    ['Keep free shipping 3 to 10 January', ...week]
  ] as [string, string, string, string?][])(
    'offers nothing for "%s" as %s to %s',
    (text, from, to, day) => expect(offer(text, from, to, day)).toBeNull()
  )

  it('counts "next week" from the message he sent now only', () => {
    expect(
      closedOffer(
        { from: '2027-01-04', to: '2027-01-10' },
        { messages: ['No emails next week', 'thanks'], today, now: true }
      )
    ).toBeNull()
    expect(
      closedOffer(
        { from: '2027-01-04', to: '2027-01-10' },
        { messages: ['No emails next week'], today, now: false }
      )
    ).toBeNull()
  })

  it('refuses days that are over, the wrong way round or too long', () => {
    expect(
      offer('closed 3 to 10 December', '2026-12-03', '2026-12-10')
    ).toBeNull()
    expect(
      offer('closed 3 to 10 January', '2027-01-10', '2027-01-03')
    ).toBeNull()
    expect(
      offer('closed 3 January to 10 May', '2027-01-03', '2027-05-10')
    ).toBeNull()
    expect(offer('closed', 'soon', 'later')).toBeNull()
    expect(
      closedOffer(null, { messages: ['closed'], today, now: true })
    ).toBeNull()
  })

  it('tells him how to write them when his words were not understood', () => {
    const help = (text: string, from: string, to: string) =>
      closedHelp({ from, to }, { messages: [text], today, now: true })
    expect(
      help('closed the second week after New Year', '2027-01-11', '2027-01-17')
    ).toBe(true)
    // It has its button.
    expect(help('closed 3 to 10 January', ...week)).toBe(false)
    // He never said it, or no two days can say it.
    expect(help('Our sale is 3 to 10 January', ...week)).toBe(false)
    expect(help('We are closed every Monday', '2027-01-04', '2027-01-04')).toBe(
      false
    )
    expect(closedHelp(null, { messages: ['closed'], today, now: true })).toBe(
      false
    )
  })

  it('names the emails of a month plan that land on a closed day', () => {
    const campaigns = [
      { date: '2027-01-02', title: 'Before' },
      { date: '2027-01-04', title: 'Winter tea' },
      { date: '2027-01-10', title: 'Last day' }
    ]
    expect(closedClash(campaigns, [kept])).toBe(
      'You are closed on the day of: “Winter tea” (Mon 4 January 2027), “Last day” (Sun 10 January 2027). Ask me to move them, or keep them.'
    )
    expect(closedClash(campaigns.slice(0, 1), [kept])).toBeNull()
    expect(closedClash(campaigns, [])).toBeNull()
  })

  it('says on the button exactly what is saved', () => {
    expect(closedOfferLabel(kept)).toBe(
      'No campaign emails: Sun 3 January to Sun 10 January 2027'
    )
    expect(closedOfferLabel({ from: '2026-12-28', to: '2027-01-04' })).toBe(
      'No campaign emails: Mon 28 December 2026 to Mon 4 January 2027'
    )
    expect(closedOfferLabel({ from: week[0], to: week[0] })).toBe(
      'No campaign emails: Sun 3 January 2027'
    )
    expect(closedOfferSchema.safeParse({ from: 'x', to: 'y' }).success).toBe(
      false
    )
  })

  it.each([
    `closed ${'3 to 10, '.repeat(550)}`,
    `no emails ${'3 1 , '.repeat(830)}`,
    'pause a b c '.repeat(410),
    'closed 3 January '.repeat(290),
    'closed 3 to 10 January. '.repeat(200),
    `closed ${'January 3, 4, '.repeat(350)}`,
    `keep ${'a'.repeat(4900)}`,
    'back open again in the office to '.repeat(150)
  ])('stays quick on a long message (%#)', (text) => {
    const start = Date.now()
    offer(text, ...week)
    offer([text, text], '2027-01-03', '2027-01-14')
    expect(Date.now() - start).toBeLessThan(1500)
  })
})
