import { describe, expect, it } from 'vitest'
import { closedStretches, mayBeClosed } from './closed-said'

// A Wednesday.
const today = '2026-12-30'
const read = (messages: string | string[], now = true) => [
  ...new Set(
    closedStretches({ messages: [messages].flat(), today, now }).map(
      ([from, last]) => `${from.slice(2)}>${last.slice(2)}`
    )
  )
]

describe('every stretch in a text, and no other', () => {
  const week = '27-01-03>27-01-10'
  it.each<[string | string[], string[]]>([
    // Two closures stay two.
    [
      'We are closed on 1 January and 27 to 31 January',
      ['27-01-01>27-01-01', '27-01-27>27-01-31']
    ],
    [
      'We are closed January 1 and January 27-29',
      ['27-01-01>27-01-01', '27-01-27>27-01-29']
    ],
    [
      'We are closed 5 January and 1 to 10 February',
      ['27-01-05>27-01-05', '27-02-01>27-02-10']
    ],
    [
      "We're closed 8 February and from 8 to 20 March",
      ['27-02-08>27-02-08', '27-03-08>27-03-20']
    ],
    [
      'No emails on 5 January and from 5 February to 8 February',
      ['27-01-05>27-01-05', '27-02-05>27-02-08']
    ],
    [
      'closed on Friday and from Monday to Wednesday',
      ['27-01-01>27-01-01', '27-01-04>27-01-06']
    ],
    [
      'We are closed today and from Monday to Wednesday',
      ['26-12-30>26-12-30', '27-01-04>27-01-06']
    ],
    [
      'Fermés le 5 janvier et du 27 au 29 janvier',
      ['27-01-05>27-01-05', '27-01-27>27-01-29']
    ],
    [
      'Geschlossen am 5. Januar und vom 27. bis 29. Januar',
      ['27-01-05>27-01-05', '27-01-27>27-01-29']
    ],
    [
      'Cerrado el 5 de enero y del 27 al 29 de enero',
      ['27-01-05>27-01-05', '27-01-27>27-01-29']
    ],
    [
      ['We are closed on 1 January', '27 to 31 January'],
      ['27-01-01>27-01-01', '27-01-27>27-01-31']
    ],
    // The day he opens again is open.
    [
      'Closed 3 and 4 January, back on 5 January',
      ['27-01-03>27-01-03', '27-01-04>27-01-04', '27-01-03>27-01-04']
    ],
    ['We are closed tomorrow, back on Friday', ['26-12-31>26-12-31']],
    [
      'We are closed 24 and 25 December but not 26 December',
      ['27-12-24>27-12-24', '27-12-25>27-12-25', '27-12-24>27-12-25']
    ],
    ['We are closed next week, back on Friday', ['27-01-04>27-01-07']],
    ['No emails next week except Friday', []],
    [
      'We are closed on Friday and open Saturday to Monday',
      ['27-01-01>27-01-01']
    ],
    ['closed from 3 January to 11 January when we open again', [week]],
    ['Closed from 3 January, back on the 11th', [week]],
    ['closed 3 to 10 January, back on 11 January', [week]],
    ['We close on 3 January and reopen on 11 January', [week]],
    [['we are on holiday from 3 january', 'back on the 11th'], [week]],
    // An open day inside makes two closures; he is asked to write them.
    ['We are closed 3 to 10 January except 5 January', []],
    ['We are closed 3 to 10 January but open on 6 January', []],
    // A part of a month or a week is not all of it.
    ['We are closed two days next month, I will tell you which', []],
    ['We are closed next week on Tuesday', ['27-01-05>27-01-05']],
    ['We are closed one Saturday in August', []],
    ['We are closed the first Monday of February', []],
    ['We are closed for a weekend in August', []],
    ['We are closed the last week of January', []],
    ['closed 2-4 days in January', []],
    ['No emails in January about discounts please', []],
    ['We are closed all of July', ['27-07-01>27-07-31']],
    [
      'closed from July to August',
      ['27-07-01>27-07-31', '27-08-01>27-08-31', '27-07-01>27-08-31']
    ],
    // Days that are about something else.
    ['closed on 3 January, our sale is on 4 January', ['27-01-03>27-01-03']],
    [
      'closed on January 10. Our sale runs 3 to 5 February',
      ['27-01-10>27-01-10']
    ],
    [
      '20% off until 10 January, no emails on 11 January',
      ['27-01-11>27-01-11']
    ],
    [
      'Plan 4 emails between 3 and 20 January, we are closed 10 January',
      ['27-01-10>27-01-10']
    ],
    [
      'The launch is on 5 January so no emails on 6 January',
      ['27-01-06>27-01-06']
    ],
    ['We moved the holiday from 5 January to 8 January', []],
    ['We close at 5 on 3 January', []],
    [
      'We are open 3 to 10 January but closed 11 January',
      ['27-01-11>27-01-11']
    ],
    ['closed from 3 January onwards', []],
    ['closed 3 to 10', []],
    // More ways to say one stretch.
    ['We are closed for the event on 5 January', ['27-01-05>27-01-05']],
    ['closed Sun 3 to Sun 10 January', [week]],
    ['closed Jan. 3 to Jan. 10 for inventory', [week]],
    ['closed 3rd January through to 10th January', [week]],
    ['3 to 10 January we are closed', [week]],
    ['Our Christmas holidays are 3 to 10 January', [week]],
    [
      'Hallo, wir haben vom 3. Januar bis zum 10. Januar geschlossen, danke',
      [week]
    ],
    ['Fermé entre le 3 et le 10 janvier', [week]],
    ['away till the 9th', ['26-12-30>27-01-09']],
    ['closed from now until 10 January', ['26-12-30>27-01-10']],
    ['We are closed 28 December to 4 January', ['26-12-28>27-01-04']],
    [
      'we are closed tomorrow and the day after tomorrow',
      ['26-12-31>26-12-31', '27-01-01>27-01-01', '26-12-31>27-01-01']
    ]
  ])('%j', (text, stretches) => {
    expect(read(text).sort()).toEqual([...stretches].sort())
  })

  it.each([
    'like every year',
    'so please move every email',
    'as always',
    'ok?',
    'for inventory',
    'and we usually sell a lot then'
  ])('keeps the stretch when he adds "%s"', (more) => {
    expect(read(`We are closed 3 to 10 January, ${more}`)).toEqual([week])
  })

  it.each([
    'Do not send emails 3 to 10 January, ok?',
    'Is it possible to have no emails 3 to 10 January?',
    "I won't send any emails 3 to 10 January",
    "We won't be sending emails 3 to 10 January",
    "We can't send emails 3 to 10 January",
    "We're not working 3 to 10 January",
    "We don't work 3 to 10 January",
    'We are out 3 to 10 January',
    'Vacation 3 to 10 January',
    'We are on annual leave 3 to 10 January',
    "We're on Christmas holidays 3 to 10 January",
    "We're taking the week off 3 to 10 January",
    'Turn off emails 3 to 10 January',
    'Pause everything 3 to 10 January',
    'No quiero correos del 3 al 10 de enero',
    'Niente email dal 3 al 10 gennaio',
    'Pas de campagne du 3 au 10 janvier'
  ])('knows "%s"', (text) => {
    expect(read(text)).toEqual([week])
  })

  it('finds the week around Christmas, also when it is almost over', () => {
    const text = "We're always closed between Christmas and New Year"
    expect(read(text)).toContain('26-12-24>27-01-01')
    expect(
      closedStretches({ messages: [text], today: '2026-11-10', now: true })
    ).toContainEqual(['2026-12-24', '2027-01-01'])
    expect(
      closedStretches({
        messages: ['We are closed for Christmas from the 24th until the 2nd'],
        today: '2026-11-10',
        now: true
      })
    ).toContainEqual(['2026-12-24', '2027-01-02'])
  })
})

// Half understood is not understood: then he gets the help line, not a button.
describe('sentences of the second review', () => {
  const at = (day: string, text: string | string[]) => [
    ...new Set(
      closedStretches({
        messages: [text].flat(),
        today: day,
        now: true
      }).map(([from, last]) => `${from.slice(2)}>${last.slice(2)}`)
    )
  ]
  const week = '27-01-03>27-01-10'

  it.each([
    'From 24 December we are closed until 4 January',
    'We are closed from 24 December at noon until 4 January',
    'We close 24 December and stay closed until 4 January',
    'Ab 24. Dezember sind wir bis 4. Januar geschlossen',
    "À partir du 24 décembre nous sommes fermés jusqu'au 4 janvier",
    'A partir del 24 de diciembre estamos cerrados hasta el 4 de enero',
    'Dal 24 dicembre siamo chiusi fino al 4 gennaio',
    'Vanaf 24 december zijn wij gesloten tot 4 januari'
  ])('starts on the day he names: "%s"', (text) => {
    expect(at('2026-12-10', text)).toEqual(['26-12-24>27-01-04'])
  })
  it.each([
    'We are open until 23 December, then closed until 4 January',
    'Our sale runs until 23 December, then we are closed until 4 January',
    'Abierto hasta el 23 de diciembre y cerrado hasta el 4 de enero'
  ])('never starts today when he names another day: "%s"', (text) => {
    expect([at('2026-12-10', text), mayBeClosed([text])]).toEqual([[], true])
  })
  it('never offers the days he is open, in French too', () => {
    expect(
      at(
        '2026-12-10',
        "Ouvert jusqu'au 23 décembre puis fermé jusqu'au 4 janvier"
      )
    ).toEqual([])
  })
  it.each([
    'closed until next year',
    'No emails until the end of the year',
    'No emails for the rest of the year'
  ])('knows the end of the year: "%s"', (text) => {
    expect(at('2026-12-10', text)).toContain('26-12-10>26-12-31')
  })

  it.each([
    'closed 3 to 11 January, on the 11th we are open again',
    'closed 3 to 11 January. On 11 January we are open again.',
    'closed 3 to 11 January, first day open is 11 January',
    'closed 3 to 11 January, the 11th is our first working day',
    'we are closed 3 january to 11 january, back that day',
    'Fermé du 3 au 11 janvier, réouverture le 11 janvier',
    'Geschlossen vom 3. bis 11. Januar, am 11. sind wir wieder da',
    'Cerrado del 3 al 11 de enero, volvemos el 11 de enero',
    'Gesloten van 3 tot 11 januari, 11 januari weer open',
    'Fechado de 3 a 11 de janeiro, reabrimos dia 11',
    'Closed 3 January until reopening on 11 January',
    'We go on holiday on 3 January and come back on 11 January',
    'We are closed 3 January to 10 January, 11 January we start'
  ])('leaves the day he opens open: "%s"', (text) => {
    expect(at(today, text)).toEqual([week])
  })

  it.each([
    'Fermés une semaine en janvier',
    'Wir haben im August zwei Wochen geschlossen',
    'Cerrado una semana en enero',
    'Chiusi in gennaio per due settimane',
    'Twee weken gesloten in januari',
    'Fechados duas semanas em janeiro',
    'closed for a fortnight in August',
    'closed several times in January',
    'closed on certain days in January',
    'closed for a bit in January',
    'closed for a while in January',
    'closed now and then in January',
    'closed in January but not the whole month',
    'closed first two weeks of January',
    'closed the 2nd week of January',
    'closed Black Friday',
    'We take a holiday in August',
    'We are closed in August, not sure which days yet',
    'We are closed in August, I will tell you the days later'
  ])('takes no part for the whole: "%s"', (text) => {
    expect([at(today, text), mayBeClosed([text])]).toEqual([[], true])
  })

  it.each([
    'No estamos cerrados del 3 al 10 de enero',
    'No vamos a estar cerrados del 3 al 10 de enero',
    'Non siamo chiusi dal 3 al 10 gennaio',
    'We zijn niet gesloten van 3 tot 10 januari',
    'Não estamos fechados de 3 a 10 de janeiro',
    'Nous ne fermons pas du 3 au 10 janvier',
    'Wir haben vom 3. bis 10. Januar keinen Urlaub',
    'Wir haben vom 3. bis 10. Januar kein Urlaub',
    'We are not on holiday 3 to 10 January',
    'We are not closing 3 to 10 January',
    'we arent closed 3 to 10 January',
    "Don't stop emails 3 to 10 January",
    'Last year we closed 3 to 10 January',
    'We used to be closed 3 to 10 January',
    'There is no email on 5 January, add one',
    'The plan has no emails 3 to 10 January',
    'Why is there no email on 5 January',
    'If we are closed 3 to 10 January, what happens?',
    'No emails to VIPs 3 to 10 January',
    'No sale emails 3 to 10 January',
    'Voting closed 5 January',
    'Forget that we are closed 3 to 10 January'
  ])('offers nothing after "%s"', (text) => {
    expect(at(today, text)).toEqual([])
  })

  it.each([
    'were closed 3 to 10 january',
    'pls dont send emails 3-10 jan',
    'we wont be open 3 to 10 January',
    'closed 3jan-10jan',
    'Send nothing 3 to 10 January',
    'We are unavailable 3 to 10 January',
    'Non inviare email dal 3 al 10 gennaio',
    'Betriebsurlaub vom 3. bis 10. Januar',
    'Wir sind vom 3. bis einschließlich 10. Januar im Urlaub',
    'Nous sommes en congé du 3 au 10 janvier',
    'We have stocktaking 3 to 10 January so no emails',
    'closed 3 to 10 January, sale 11 to 20 January',
    'We are closed 3 to 10 January, then plan 4 emails from 11 January to 20 January',
    'No emails 3 to 10 January, but one on 11 January'
  ])('knows how people type it: "%s"', (text) => {
    expect(at(today, text)).toEqual([week])
  })
  it.each([
    'Wir haben nächste Woche geschlossen',
    'Fermés la semaine prochaine',
    'Cerrado la próxima semana',
    'Chiusi la prossima settimana',
    'Volgende week gesloten',
    'Nothing next week please',
    "We're closed next week, can you plan around it?",
    'We are closed next week so please move the emails'
  ])('knows next week: "%s"', (text) => {
    expect(at(today, text)).toEqual([
      '27-01-04>27-01-08',
      '27-01-04>27-01-09',
      '27-01-04>27-01-10'
    ])
  })

  it.each<[string | string[], string[]]>([
    ['Sale 3 to 10 January, no emails 11 January', ['27-01-11>27-01-11']],
    [
      'We are closed on 5 January, send it on 6 January instead',
      ['27-01-05>27-01-05']
    ],
    ['We are closed on 5 January, 6 January is ok', ['27-01-05>27-01-05']],
    ['We are closed Friday but Saturday we work', ['27-01-01>27-01-01']],
    [
      'We are closed 5 to 12 January instead of 3 to 10 January',
      ['27-01-05>27-01-12']
    ],
    [
      'We are not closed on 5 January but we are closed 6 to 8 January',
      ['27-01-06>27-01-08']
    ],
    [
      ['Plan the winter sale', '11 to 20 January', "We're closed on Sundays"],
      []
    ],
    [['11 to 20 January', 'We are closed before that'], []],
    ['closed Monday to Friday, back on Monday', ['27-01-04>27-01-08']]
  ])('keeps other days out: %j', (text, stretches) => {
    expect(at(today, text)).toEqual(stretches)
  })
  it('finds a row of weekdays that ends on the day it is today', () => {
    expect(at(today, 'closed Mon, Tue and Wed')).toContain('27-01-04>27-01-06')
  })
  it('knows the days around a holiday, one or some in a row', () => {
    expect(at(today, 'closed over new year')).toContain('26-12-31>27-01-01')
    expect(at('2026-12-10', 'closed over Christmas')).toContain(
      '26-12-24>26-12-26'
    )
    expect(at(today, 'closed for Christmas and New Year')).not.toContain(
      '27-01-02>27-12-24'
    )
  })
  it.each<[string, string, string[]]>([
    [today, 'We are closed on Friday, back next week', ['27-01-01>27-01-01']],
    [today, 'We are closed tomorrow, back next week', ['26-12-31>26-12-31']],
    [
      today,
      'closed 3 January, back the week of 11 January',
      ['27-01-03>27-01-03']
    ],
    [today, 'We are closed 3 to 10 January but open all of February', [week]],
    ['2027-01-02', 'closed 3 to 10 January, back next month', [week]],
    [
      '2027-01-02',
      'We are closed 3 to 10 January, the rest of the month we are open',
      [week]
    ]
  ])('needs no exact day to open again: on %s "%s"', (day, text, stretches) => {
    expect(at(day, text)).toEqual(stretches)
  })
  it('never fails on a closure and an opening in one text', () => {
    const when = [
      'on Friday',
      'tomorrow',
      'this week',
      'next week',
      'next month',
      'in February',
      '5 January',
      '3 to 10 January',
      'from 3 January',
      'until 10 January',
      'the week of 11 January',
      'for two weeks',
      'the rest of the month',
      'until the end of the year',
      'over Christmas',
      'on Mondays'
    ]
    for (const closed of when)
      for (const open of when)
        for (const joint of [', ', ' but ', ' and ', '. ', '\n'])
          for (const said of [
            `We are closed ${closed}${joint}back ${open}`,
            `We are open ${open}${joint}closed ${closed}`
          ])
            for (const now of [true, false])
              for (const [from, last] of closedStretches({
                messages: [said],
                today,
                now
              }))
                expect(from <= last, said).toBe(true)
  })

  it.each<string | string[]>([
    'We are open until 23 December. Then closed until 4 January.',
    'Wir haben bis zum 23. Dezember offen. Dann bis 4. Januar geschlossen.',
    'Our sale ends 20 December. We are closed until 4 January.',
    ['We are closed starting 24 December', 'no emails until 4 January please'],
    'We are working until 23 December, then closed until 4 January'
  ])('does not start today when he named a day before: %j', (text) => {
    expect([at('2026-12-10', text), mayBeClosed([text].flat())]).toEqual([
      [],
      true
    ])
  })
  it('never makes a closure from today out of the day he leaves', () => {
    expect(
      at(
        '2026-12-10',
        'We go on holiday 24 December. No emails until 4 January please.'
      )
    ).not.toContain('26-12-10>27-01-04')
  })
  it.each<string | string[]>([
    'We are closed until 4 January. Sale starts 6 January.',
    'Merry Christmas! We are closed until 4 January',
    'Plan 4 emails for January. We are closed until 4 January.',
    ['We are closed until 4 January', 'no emails until 4 January please'],
    ['Plan a sale for 6 January', 'We are closed until 4 January']
  ])('still starts today: %j', (text) => {
    expect(at('2026-12-10', text)).toEqual(['26-12-10>27-01-04'])
  })

  it.each([
    'We are closed next week for inventory',
    'We are closed next week for renovation',
    'We are closed next week due to illness',
    'The cafe is closed next week',
    'Fermés la semaine prochaine pour inventaire'
  ])('knows next week with a reason: "%s"', (text) => {
    expect(at(today, text)).toContain('27-01-04>27-01-10')
  })
  it('knows a whole month of his own shop, not of a job in it', () => {
    expect(at(today, 'Our bakery is closed in August')).toEqual([
      '27-08-01>27-08-31'
    ])
    for (const text of [
      'We are closed in August for inventory',
      'Our supplier is closed next week',
      'closed one day next week for inventory',
      'We are closed next week in the mornings'
    ])
      expect(at(today, text), text).toEqual([])
  })
  it('knows working from not working', () => {
    expect(at(today, 'We are working 3 to 10 January')).toEqual([])
    for (const text of [
      'We are not working 3 to 10 January',
      "We don't work 3 to 10 January",
      'Nobody is working 3 to 10 January'
    ])
      expect(at(today, text), text).toEqual([week])
  })
  it('forgets "next Friday" of an earlier message', () => {
    expect(
      closedStretches({
        messages: ['We are closed 3 January, back next Friday'],
        today,
        now: false
      })
    ).toEqual([])
  })
})

/**
 * Two closures in one text, in both orders, in each way to write a day, a
 * range and "and": exactly these two are read, never a mix of their days.
 */
describe('two closures are never mixed', () => {
  const names = {
    en: 'January February March',
    de: 'Januar Februar März',
    fr: 'janvier février mars',
    es: 'enero febrero marzo'
  }
  const at = (day: string, lang: keyof typeof names) => ({
    d: Number(day.slice(8)),
    m: names[lang].split(' ')[Number(day.slice(5, 7)) - 1]!
  })
  type Style = {
    say: string
    day: (day: string) => string
    range: ((from: string, last: string) => string)[]
    and: string[]
  }
  const same = (a: string, b: string) => a.slice(0, 7) === b.slice(0, 7)
  const en = (day: string) => at(day, 'en')
  const styles: Record<string, Style> = {
    'day first': {
      say: 'We are closed ',
      day: (x) => `${en(x).d} ${en(x).m}`,
      range: [
        (a, b) => `${en(a).d} ${en(a).m} to ${en(b).d} ${en(b).m}`,
        (a, b) => `from ${en(a).d} ${en(a).m} until ${en(b).d} ${en(b).m}`,
        (a, b) => `between ${en(a).d} ${en(a).m} and ${en(b).d} ${en(b).m}`,
        (a, b) =>
          same(a, b)
            ? `${en(a).d}-${en(b).d} ${en(b).m}`
            : `${en(a).d} ${en(a).m} - ${en(b).d} ${en(b).m}`
      ],
      and: [' and ', ', ', ' and also ', ' and then again ', ' & ', ' plus ']
    },
    'month first': {
      say: 'No emails ',
      day: (x) => `on ${en(x).m} ${en(x).d}`,
      range: [
        (a, b) => `${en(a).m} ${en(a).d} to ${en(b).m} ${en(b).d}`,
        (a, b) => `from ${en(a).m} ${en(a).d} through ${en(b).m} ${en(b).d}`,
        (a, b) =>
          same(a, b)
            ? `${en(a).m} ${en(a).d}–${en(b).d}`
            : `${en(a).m} ${en(a).d} – ${en(b).m} ${en(b).d}`
      ],
      and: [' and ', ', ', ' and also ', ' as well as ']
    },
    numbers: {
      say: 'closed ',
      day: (x) => x,
      range: [(a, b) => `${a} to ${b}`, (a, b) => `${a} - ${b}`],
      and: [' and ', ', ']
    },
    German: {
      say: 'Geschlossen ',
      day: (x) => `am ${at(x, 'de').d}. ${at(x, 'de').m}`,
      range: [
        (a, b) =>
          `vom ${at(a, 'de').d}. ${at(a, 'de').m} bis ${at(b, 'de').d}. ${at(b, 'de').m}`,
        (a, b) =>
          same(a, b)
            ? `vom ${at(a, 'de').d}. bis zum ${at(b, 'de').d}. ${at(b, 'de').m}`
            : `${at(a, 'de').d}. ${at(a, 'de').m} - ${at(b, 'de').d}. ${at(b, 'de').m}`
      ],
      and: [' und ', ', ']
    },
    French: {
      say: 'Fermés ',
      day: (x) => `le ${at(x, 'fr').d} ${at(x, 'fr').m}`,
      range: [
        (a, b) =>
          same(a, b)
            ? `du ${at(a, 'fr').d} au ${at(b, 'fr').d} ${at(b, 'fr').m}`
            : `du ${at(a, 'fr').d} ${at(a, 'fr').m} au ${at(b, 'fr').d} ${at(b, 'fr').m}`
      ],
      and: [' et ', ', ']
    },
    Spanish: {
      say: 'Cerrado ',
      day: (x) => `el ${at(x, 'es').d} de ${at(x, 'es').m}`,
      range: [
        (a, b) =>
          same(a, b)
            ? `del ${at(a, 'es').d} al ${at(b, 'es').d} de ${at(b, 'es').m}`
            : `del ${at(a, 'es').d} de ${at(a, 'es').m} al ${at(b, 'es').d} de ${at(b, 'es').m}`
      ],
      and: [' y ', ', ']
    }
  }
  // Same days in other months, days inside each other's numbers, long and
  // short ones; none is next to another, which would be one closure.
  const closures: [string, string][] = [
    ['2027-01-01', '2027-01-01'],
    ['2027-01-05', '2027-01-05'],
    ['2027-01-07', '2027-01-10'],
    ['2027-01-27', '2027-01-31'],
    ['2027-02-05', '2027-02-05'],
    ['2027-02-07', '2027-02-10'],
    ['2027-02-20', '2027-03-03'],
    ['2027-03-05', '2027-03-20']
  ]
  it.each(Object.entries(styles))('%s', (_, { say, day, range, and }) => {
    const wrong: string[] = []
    let count = 0
    for (const first of closures)
      for (const second of closures) {
        if (first === second) continue
        const words = ([from, last]: [string, string]) =>
          from === last ? [day(from)] : range.map((say) => say(from, last))
        const expected = [first, second]
          .map(([from, last]) => `${from.slice(2)}>${last.slice(2)}`)
          .sort()
          .join(' ')
        for (const a of words(first))
          for (const b of words(second))
            for (const text of [
              ...and.map((join) => say + a + join + b),
              `${say + a}. ${say}${b}`,
              [say + a, b],
              [say + a, say + b]
            ]) {
              count++
              const found = read(text).sort().join(' ')
              if (found !== expected)
                wrong.push(`${JSON.stringify(text)}: ${found}`)
            }
      }
    expect(wrong.slice(0, 20)).toEqual([])
    expect(count).toBeGreaterThan(200)
  })
})

describe('the line that tells him how to write them', () => {
  it.each([
    'We are closed 3 to 10 January except 5 January',
    'We are closed two days next month, I will tell you which',
    'closed from 3 January onwards',
    'No emails next week except Friday',
    'We are closed 3 to 10 January and on Sundays',
    'We reopen on 10 January'
  ])('shows after "%s"', (text) => {
    expect([read(text), mayBeClosed([text])]).toEqual([[], true])
  })
  it.each([
    'Our sale is 3 to 10 January',
    'We were closed 3 to 10 January',
    'We won’t be closed 3 to 10 January',
    'We are closed on Sundays',
    'When are we closed in January?'
  ])('stays away after "%s"', (text) => {
    expect([read(text), mayBeClosed([text])]).toEqual([[], false])
  })
})

it('stays quick on a very long message', () => {
  const start = performance.now()
  for (const part of [
    'closed 3 January ',
    'closed January 3, 4, ',
    'closed 3 to 10 January. ',
    'closed tomorrow and monday ',
    'back open again in the office to ',
    'closed 3 1 , ',
    'our new summer ',
    'plan me 4 new ',
    'move the big ',
    'no emails about '
  ]) {
    const text = part.repeat(Math.ceil(5000 / part.length))
    closedStretches({ messages: [text, text], today, now: true })
    mayBeClosed([text, text])
  }
  expect(performance.now() - start).toBeLessThan(5000)
})
