import { describe, expect, it } from 'vitest'
import {
  addDays,
  datePlan,
  findPlaybook,
  playbooks,
  touchpointsFor
} from './playbooks'
import {
  applyHeard,
  messageQuestion,
  noAnswers,
  offersFor,
  typedMessage
} from './send-brief'
import {
  changeMessages,
  firstDay,
  holidayDay,
  sequenceAsk,
  setupBrief,
  saysMessage,
  saysRemove,
  sendableFrom,
  tooSoon
} from './sequence-questions'

const ask = (id: string) => {
  const playbook = findPlaybook(id)!
  return sequenceAsk(playbook, touchpointsFor(playbook, 'aggressive'))
}
describe('what GROS asks for a sequence', () => {
  it('asks for a code only where one can belong', () => {
    const withCode = playbooks
      .map(({ id }) => id)
      .filter((id) => ask(id).questions.includes('offer'))
    expect(withCode).toContain('sale-event')
    expect(withCode).toContain('win-back')
    for (const id of ['restock', 'founder-story', 'free-shipping'])
      expect(withCode).not.toContain(id)
  })
  it('asks for the deal when a sale has no code', () => {
    const answers = { ...noAnswers, sequence: ask('sale-event') }
    expect(messageQuestion({ ...answers, offer: null })).toEqual({
      label: 'What is the deal?',
      required: true
    })
    expect(messageQuestion({ ...answers, offer: 'TEN' }).required).toBe(false)
    expect(
      messageQuestion({ ...noAnswers, sequence: ask('giveaway') })
    ).toEqual({
      label: 'What can they win, and how do they enter?',
      required: true
    })
  })
  it('tells the writer what a short answer is about', () => {
    expect(setupBrief(ask('preorder'), 'January 8', undefined, 'Balm')).toBe(
      'Pre-orders ship: January 8'
    )
    expect(setupBrief(ask('sale-event'), '20% off', null, 'Balm')).toBe(
      'The deal: 20% off'
    )
    expect(setupBrief(ask('restock'), '', undefined, 'Balm')).toBe(
      'Restock: Balm'
    )
    expect(typedMessage('Next Friday', true, true)).toBeNull()
    expect(typedMessage('Next Friday', true)).toBe('Next Friday')
  })
  it('never takes a time for the main day', () => {
    const answers = {
      ...noAnswers,
      date: '2027-01-03',
      sequence: ask('restock')
    }
    const heard = applyHeard(
      answers,
      [],
      {
        products: [],
        offer: null,
        message: null,
        audience: null,
        date: null,
        time: '15:00'
      },
      { products: [], audiences: [], offers: [] },
      '2026-12-29',
      true
    )
    expect(heard.answers.time).toBe('15:00')
    expect(heard.log).toEqual([])
  })
  it('keeps a holiday answered when he only changes the time', () => {
    const day = { answer: 'date' as const, heard: true as const }
    const heard = applyHeard(
      { ...noAnswers, date: '2027-01-01', sequence: ask('new-year') },
      [day],
      {
        products: [],
        offer: null,
        message: null,
        audience: null,
        date: null,
        time: '09:00'
      },
      { products: [], audiences: [], offers: [] },
      '2026-12-29',
      true
    )
    expect(heard.answers.time).toBe('09:00')
    expect(heard.log).toEqual([day])
  })
  it('shows no product for a plan of texts only', () => {
    const texts = sequenceAsk(findPlaybook('restock')!, [
      { day: 0, channel: 'sms' }
    ])
    expect(texts.questions).not.toContain('products')
  })
  it.each([
    ['restock', 'When is restock day?'],
    ['sale-event', 'When does the sale start?'],
    ['vip-early-access', 'When does the VIP access open?'],
    ['founder-story', 'When should the first email go out?']
  ])('asks for the day of %s in plain words', (id, text) => {
    expect(ask(id).text.date).toBe(text)
  })
  it.each([
    ['bfcm', '2026-12-29', '2027-11-26'],
    ['valentines', '2026-12-29', '2027-02-14'],
    ['mothers-day', '2027-01-05', '2027-05-09'],
    ['fathers-day', '2027-01-05', '2027-06-20'],
    ['new-year', '2026-12-29', '2027-01-01']
  ])('knows the next day of %s', (id, today, day) => {
    expect(holidayDay(findPlaybook(id)!, today)).toBe(day)
  })
  it('starts other sequences as soon as every message fits', () => {
    const restock = findPlaybook('restock')!
    expect(firstDay(restock, '2026-12-01', '2026-12-29')).toBe('2027-01-03')
    expect(firstDay(restock, '2027-02-01', '2026-12-29')).toBe('2027-02-01')
  })
  it('suggests no first day that puts a message on a closed day', () => {
    const restock = findPlaybook('restock')!
    const closed = [{ from: '2027-01-02', to: '2027-01-10' }]
    const day = firstDay(restock, '2026-12-01', '2026-12-29', closed)
    const dates = restock.touchpoints.map((tp) => addDays(day, tp.day))
    expect(day > '2027-01-10').toBe(true)
    expect(dates.filter((d) => d >= '2027-01-02' && d <= '2027-01-10')).toEqual(
      []
    )
    expect(firstDay(restock, '2026-12-01', '2026-12-29', null)).toBe(
      '2027-01-03'
    )
    // A holiday does not move.
    expect(
      firstDay(findPlaybook('new-year')!, '2026-12-01', '2026-12-29', [
        { from: '2027-01-01', to: '2027-01-02' }
      ])
    ).toBe('2027-01-01')
  })
  it('offers a code only when it lives until the last message', () => {
    const sequence = { ...ask('sale-event'), lastDay: 3 }
    const codes = [{ expiresAt: '2027-01-12' }, { expiresAt: '2027-01-13' }, {}]
    expect(offersFor(codes, { date: '2027-01-10', sequence })).toHaveLength(2)
    expect(offersFor(codes, { date: '2027-01-10' })).toHaveLength(3)
  })
})

describe('CAMP-SEQ-CHAT-002: a day that is too soon', () => {
  const drop = findPlaybook('product-drop')!
  const all = touchpointsFor(drop, 'aggressive')
  const soon = (
    anchor: string,
    from: string,
    closed?: { from: string; to: string }[]
  ) => tooSoon(drop, datePlan(all, anchor, from), anchor, from, closed)

  it('asks to change the date or to remove the messages, by name', () => {
    const told = soon('2027-01-01', '2026-12-30')!
    expect(told.text).toBe(
      'Friday, January 1 is too soon for 3 of the 11 messages. The time to send “First tease”, “Behind the product” and “Build anticipation” has already passed. Do you want to change the date, or remove them? With drop day on Wednesday, January 6, all of them can go out.'
    )
    expect(told.later?.date).toBe('2027-01-06')
    expect(told.keep?.done).toBe(
      'Done, I removed them. The rest goes out, with drop day on Friday, January 1.'
    )
    expect(soon(told.later!.date, '2026-12-30')).toBeNull()
  })
  it('stays away from closed days and never moves a holiday', () => {
    expect(
      soon('2027-01-01', '2026-12-30', [
        { from: '2026-12-30', to: '2026-12-31' }
      ])?.later?.date
    ).toBe('2027-01-08')
    const friday = playbooks.find((p) => p.anchor === 'Black Friday')!
    const day = holidayDay(friday, '2026-11-26')!
    const told = tooSoon(
      friday,
      datePlan(touchpointsFor(friday, 'aggressive'), day, '2026-11-26'),
      day,
      '2026-11-26'
    )!
    expect(told.later).toBeNull()
    expect(told.keep).not.toBeNull()
    // The wrong day by mistake: GROS offers the holiday itself.
    const valentine = playbooks.find((p) => p.anchor === 'Valentine’s Day')!
    const plan = (at: string) =>
      datePlan(touchpointsFor(valentine, 'aggressive'), at, '2026-12-30')
    expect(
      tooSoon(valentine, plan('2026-12-31'), '2026-12-31', '2026-12-30')?.later
        ?.date
    ).toBe('2027-02-14')
    const birthday = playbooks.find((p) => p.anchor === 'Birthday')!
    expect(
      tooSoon(
        birthday,
        datePlan(
          touchpointsFor(birthday, 'aggressive'),
          '2026-12-30',
          '2026-12-31'
        ),
        '2026-12-30',
        '2026-12-31'
      )?.later
    ).toBeNull()
  })
  it('reads a typed "remove them", and nothing that means more', () => {
    for (const words of ['remove them', 'Yes, remove these 3 emails.', 'skip'])
      expect(saysRemove(words)).toBe(true)
    for (const words of [
      'remove the last chance email',
      'don’t remove them',
      'remove them?',
      'move it to January 6'
    ])
      expect(saysRemove(words)).toBe(false)
  })
  it('offers no way to keep a day when nothing can go out', () => {
    const told = soon('2026-12-20', '2026-12-30')!
    expect(told.keep).toBeNull()
    expect(told.text).toContain('too soon for every message')
  })
  it('counts today as gone once its send time has passed in the store', () => {
    const at = (iso: string) =>
      sendableFrom('2026-12-30', '10:00', 'Asia/Kathmandu', Date.parse(iso))
    expect(at('2026-12-30T03:00:00Z')).toBe('2026-12-30')
    expect(at('2026-12-30T04:05:00Z')).toBe('2026-12-31')
    expect(at('2026-12-30T12:26:00Z')).toBe('2026-12-31')
    // The page is from another day: nothing to compare with.
    expect(at('2026-12-31T12:26:00Z')).toBe('2026-12-30')
  })
})

describe('CAMP-SEQ-PLAN-001: changes to the plan', () => {
  it('takes a holiday from the country of the store', () => {
    const day = (id: string, country?: string) =>
      holidayDay(findPlaybook(id)!, '2027-01-05', country)
    expect(day('mothers-day', 'GB')).toBe('2027-03-07')
    expect(day('mothers-day', 'INTL')).toBe('2027-05-09')
    expect(day('fathers-day', 'AU')).toBe('2027-09-05')
    // India's list has none: the date most countries keep.
    expect(day('fathers-day', 'IN')).toBe('2027-06-20')
    expect(day('fathers-day', 'XX')).toBe('2027-06-20')
    expect(day('restock', 'US')).toBeUndefined()
    for (const country of ['US', 'GB', 'AU', 'CA', 'NZ', 'IN', 'INTL'])
      for (const id of ['bfcm', 'valentines', 'new-year', 'mothers-day'])
        expect(day(id, country)).toMatch(/^\d{4}-/)
  })
  const drop = [
    { title: 'Early access', channel: 'email_design', out: true },
    { title: 'It’s live', channel: 'sms', out: true },
    { title: 'Last chance', channel: 'email_design', out: true },
    { title: 'First tease', channel: 'sms', out: false, late: true }
  ]
  it('gives every message of a sequence its own title', () => {
    for (const { id, touchpoints } of playbooks) {
      const titles = touchpoints.map(({ title }) => title.toLowerCase())
      expect([id, new Set(titles).size]).toEqual([id, titles.length])
    }
  })
  it.each([
    ['remove the last chance email', 'Last chance', false],
    ['Please delete “Last chance”.', 'Last chance', false],
    ['can you take its live out', 'It’s live', false],
    ['put the last chance email back', 'Last chance', true]
  ])('reads "%s" by itself', (words, title, out) => {
    expect(saysMessage(words, drop)).toEqual({ title, out: !out })
  })
  it.each([
    'remove the last email',
    'remove the last chance sms',
    'remove last chance and early access',
    'don’t remove last chance',
    'remove the discount'
  ])('leaves "%s" to GROS', (words) => {
    expect(saysMessage(words, drop)).toBeNull()
  })
  it('says only what was really done', () => {
    expect(
      changeMessages(drop, { remove: ['Last chance'], back: [] })
    ).toMatchObject({
      remove: ['Last chance'],
      text: 'Done, I removed “Last chance”. 2 messages are left. You can still put it back.'
    })
    expect(
      changeMessages(drop, { remove: ['Not there'], back: [] }).text
    ).toMatch(/^Nothing changed/)
    // GROS asked about a late one, and he names it.
    expect(
      changeMessages(drop, { remove: ['First tease'], back: [] })
    ).toMatchObject({
      remove: ['First tease'],
      text: expect.stringMatching(/^Done, I removed “First tease”. 3 messages/)
    })
    // Its time has passed: it can not come back on this date.
    expect(
      changeMessages(drop, { remove: [], back: ['First tease'] })
    ).toMatchObject({ back: [], text: expect.stringMatching(/already passed/) })
    expect(
      changeMessages(drop, {
        remove: drop.map(({ title }) => title),
        back: []
      })
    ).toMatchObject({
      remove: [],
      text: expect.stringMatching(/^Keep at least one/)
    })
  })
})
