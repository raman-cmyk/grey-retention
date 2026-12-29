import { describe, expect, it } from 'vitest'
import { askedFor } from './ask-time'
import { emailAt, flowKinds, messagesOf, recipes, textPlans } from './recipes'
import { flowStepOf, flowStepSchema } from './recipes'
import { flowStepBrief } from './step'
import { flowTextBrief } from './text-step'
import {
  goesOut,
  laterTime,
  lasting,
  movedTo,
  timesProblem,
  without,
  type Timed
} from './times'

const plan = (kind: Parameters<typeof messagesOf>[0], texts = false): Timed[] =>
  messagesOf(kind, texts).map((m, i) => ({
    position: i + 1,
    ...(m.channel === 'text' ? { channel: 'text' as const } : {}),
    waitHours: m.waitHours,
    waitMinutes: m.waitMinutes
  }))
const hours = (n: number) => n * 60
const days = (n: number) => n * 24 * 60
/** Email now, text 10 minutes, email day 2, text day 5. */
const welcome = plan('welcome', true)
/** Email 1 hour, email day 1. */
const cart = plan('cart')
const at = (position: number, minutes: number) => ({
  do: 'time',
  position,
  minutes
})
const out = (position: number) => ({ do: 'remove', position })

describe('what the owner asks for (FLOW-118)', () => {
  it.each([
    ['send the second email after 2 days', at(2, days(2))],
    ['Send this email after 2 days.', at(1, days(2))],
    ['send it after 30 minutes', at(1, 30)],
    ['Please send email 2 after 36 hours', at(2, hours(36))],
    ['send e-mail #2 in three days', at(2, days(3))],
    ['move the last email to day 3', at(2, days(3))],
    ['change email 2 to 2 days', at(2, days(2))],
    ['Can you send the 2nd email after a week?', at(2, days(7))],
    ['the second email should go out after 2 days', at(2, days(2))],
    ['send the first email right away', at(1, 0)],
    ['send it after half an hour', at(1, 30)],
    ['after 1 hour and 30 minutes', at(1, 90)],
    ['delay the second email by 1 day', at(2, days(2))],
    ['delay the second email to 3 days', at(2, days(3))],
    ['send email 2 2 hours later', at(2, days(1) + hours(2))],
    ['send email 2 one hour earlier', at(2, days(1) - hours(1))],
    ['send the second email 2 days after the first email', at(2, 2940)],
    ['send email 2 a day after the previous one', at(2, 1500)],
    ['send it 3 hours after they leave the cart', at(1, hours(3))],
    ['remove the last email', out(2)],
    ['Delete this email', out(1)],
    ['take out email 2 from this flow', out(2)],
    ['don’t send the second email', out(2)],
    ['take this email out', out(1)],
    ['“Remove email 2”', out(2)],
    // Later than now, never "2 days after the start".
    ['move the second email back 2 days', at(2, days(3))],
    ['push back the second email 2 days', at(2, days(3))],
    ['move email 2 by 2 days', at(2, days(3))],
    ['reschedule the second email by 1 day', at(2, days(2))],
    ['set the second email back 1 day', at(2, days(2))],
    ['move the second email back to 2 days', at(2, days(2))],
    ['move the second email another 2 days', at(2, days(3))],
    ['delay it another 2 days', at(1, days(2) + 60)],
    ['remove email 2 from my flow', out(2)],
    ['delay the email 2 days', at(1, days(2) + 60)],
    ['send the email 2 days after the start', at(1, days(2))],
    ['send the email 3 days later', at(1, days(3) + 60)],
    ['make it go out after 2 days', at(1, days(2))],
    ['make it 2 days later', at(1, days(2) + 60)],
    ['I want the second email to go out after 2 days', at(2, days(2))],
    ['send it only after 3 days', at(1, days(3))],
    ['send it after an hour and a half', at(1, 90)],
    ['send it after 2 and a half days', at(1, hours(60))],
    ['send email 2 2 days after the first', at(2, days(2) + 60)],
    ['send it 2 days after someone adds to cart', at(1, days(2))]
  ])('does “%s” itself', (words, asked) => {
    expect(askedFor(words, 'cart', cart, 1)).toEqual(asked)
  })

  it.each([
    ['remove the last text', 1, out(4)],
    ['remove the text', 2, out(2)],
    ['remove this text', 2, out(2)],
    ['send text 1 after 1 hour', 1, at(2, hours(1))],
    ['send the second SMS after 6 days', 1, at(4, days(6))],
    ['send the third message after 3 days', 1, at(3, days(3))],
    ['send the text message after 20 minutes', 2, at(2, 20)]
  ] as const)('tells emails and texts apart: “%s”', (words, open, asked) => {
    expect(askedFor(words, 'welcome', welcome, open)).toEqual(asked)
  })

  it.each([
    'Bigger photo',
    'Shorter words',
    'Say that delivery takes 2 days',
    'mention we send it in 2 days',
    'Change it to 2 days',
    'make it 2 days',
    'Remove the photo',
    'remove the first photo',
    'remove the last text',
    'remove the text',
    'remove this text',
    'remove the email address',
    'delete the text under the photo',
    'remove the last one',
    'move it higher',
    'move this text higher',
    'put the email on a white ground',
    'send them to the product page',
    'send it to the store',
    'after the photo',
    'after they left, say sorry',
    'remove "this email"',
    'send them to the 30 day returns page',
    'send the button to the 60 day guarantee page',
    'send a warmer hello and say it takes 2 days',
    'Shorter words, and say we answer after 2 days',
    'say hello and remove the last line'
  ])('leaves “%s” to the owner’s Claude', (words) => {
    expect(askedFor(words, 'cart', cart, 1)).toEqual({ do: 'claude' })
  })

  it.each([
    ['send it on Monday', /not a weekday/],
    ['send the second email at 9am', /“send email 1 after 2 days”/],
    ['delay it', /how long after the start/],
    ['send it 2 days after this email', /how long after the start/],
    ['remove it', /say “remove email 1”/],
    ['remove the third email', /has 2 emails, so there is no email 3/],
    ['make it shorter and send it after 2 days', /one at a time/],
    ['Shorter words\nSend it after 2 hours', /one at a time/],
    ['remove email 2, then make the photo bigger', /one at a time/],
    ['wait 2 days before sending this email', /how long after the start/],
    ['send it back 2 days', /how long after the start/],
    ['send it in another 2 days', /how long after the start/],
    ['move the second email 2 days', /how long after the start/],
    ['move the second email forward 2 days', /how long after the start/],
    ['make the second email later', /how long after the start/],
    ['send them a code after 2 days', /how long after the start/],
    ['2 days later', /how long after the start/],
    ['The email goes out after 2 days?', /how long after the start/],
    ['send it 5 days after the order', /starts when someone adds to cart/],
    ['send it 5 days after they check out', /starts when someone adds to cart/],
    ['send it 2 days earlier', /cannot go out that much earlier/]
  ])('asks again about “%s” instead of guessing', (words, answer) => {
    expect(askedFor(words, 'cart', cart, 1)).toEqual({
      do: 'say',
      words: expect.stringMatching(answer)
    })
  })

  it('knows what starts each flow, in the words of its page', () => {
    for (const kind of flowKinds)
      expect(
        askedFor(
          `Send it 3 days after ${recipes[kind].startWords}`,
          kind,
          plan(kind),
          1
        ),
        kind
      ).toEqual(at(1, days(3)))
    for (const [kind, words] of [
      ['shipped', 'the order'],
      ['order', 'the order ships'],
      ['order', 'their second order'],
      ['welcome', 'their first order'],
      ['order', 'they receive their order'],
      ['winback', 'they get the order'],
      ['subupcoming', 'the box arrives'],
      ['substart', 'the subscription ends'],
      ['checkout', 'they finish checkout']
    ] as const)
      expect(
        askedFor(`Send it 3 days after ${words}`, kind, plan(kind), 1).do,
        `${kind}: ${words}`
      ).toBe('say')
  })

  it('leaves the words of a text alone', () => {
    expect(
      askedFor('change the text to 24 hours', 'welcome', welcome, 2)
    ).toEqual({ do: 'claude' })
  })

  it('asks which one is meant when an email has a text message beside it', () => {
    expect(askedFor('remove the text', 'welcome', welcome, 1)).toEqual({
      do: 'say',
      words: expect.stringContaining('“text 1”')
    })
  })

  it('counts the messages that are left, not their old places', () => {
    const left = without(welcome, 1)
    expect(askedFor('remove email 1', 'welcome', left, 2)).toEqual(out(3))
    expect(
      askedFor('send the first message after 1 hour', 'welcome', left, 3)
    ).toEqual(at(2, hours(1)))
  })
})

describe('the times a flow can have', () => {
  it('takes every flow as GROS plans it', () => {
    for (const kind of flowKinds) {
      expect(timesProblem(kind, plan(kind)), kind).toBeNull()
      if (textPlans[kind])
        expect(timesProblem(kind, plan(kind, true)), kind).toBeNull()
    }
  })

  it('keeps the messages in their order and never two at once', () => {
    expect(timesProblem('cart', movedTo(cart, 1, days(1)), 1)).toBe(
      'Email 1 has to go out before Email 2, which goes out after 1 day. Choose an earlier time, or move Email 2 first.'
    )
    expect(timesProblem('cart', movedTo(cart, 2, 30), 2)).toBe(
      'Email 2 has to go out later than Email 1, which goes out after 1 hour. Choose a later time, or move Email 1 first.'
    )
    expect(timesProblem('cart', movedTo(cart, 2, days(2)), 2)).toBeNull()
  })

  it('keeps at least one email', () => {
    const one = without(plan('cart', true), 1)
    expect(timesProblem('cart', one)).toBeNull()
    expect(timesProblem('cart', without(one, 3))).toMatch(/at least one email/)
  })

  it('keeps a text about a cart inside the first 48 hours', () => {
    const texts = without(plan('cart', true), 3)
    expect(timesProblem('cart', movedTo(texts, 2, days(2)))).toBeNull()
    expect(timesProblem('cart', movedTo(texts, 2, days(3)))).toMatch(
      /first 48 hours, and Text 1 would go out after 3 days/
    )
  })

  it('stays inside what Klaviyo can look back on', () => {
    expect(timesProblem('cart', movedTo(cart, 2, days(29)))).toBeNull()
    expect(timesProblem('cart', movedTo(cart, 2, days(30)))).toMatch(
      /within 30 days/
    )
    const last = plan('lasttry')
    expect(timesProblem('lasttry', movedTo(last, 2, days(211)))).toMatch(
      /210 days at most/
    )
  })

  it('stays the same flow of the journey', () => {
    const back = plan('winback')
    expect(timesProblem('winback', movedTo(back, 1, days(60)))).toBeNull()
    expect(timesProblem('winback', movedTo(back, 1, days(10)))).toBe(
      'The first message of this flow goes out 45 days or more and less than 180 days after someone places an order. Another flow on your Journey is for the time before that.'
    )
    // Taking the first one out counts too.
    const first = movedTo(plan('welcome'), 3, days(8))
    expect(timesProblem('welcome', without(without(first, 1), 2))).toMatch(
      /less than 7 days/
    )
  })

  it('never lets a back in stock email wait', () => {
    const one = plan('restock')
    expect(timesProblem('restock', movedTo(one, 1, 60))).toMatch(
      /back in stock/
    )
    expect(laterTime('restock', one, 1)).toBeNull()
  })

  it('offers only a time that works', () => {
    expect(laterTime('cart', cart, 1)).toBe(hours(2))
    expect(laterTime('cart', cart, 2)).toBe(days(2))
    for (const kind of flowKinds)
      for (const m of plan(kind)) {
        const later = laterTime(kind, plan(kind), m.position)
        if (later === null) continue
        expect(
          askedFor(
            `Send it after ${lasting(later)}`,
            kind,
            plan(kind),
            m.position
          )
        ).toEqual(at(m.position, later))
      }
  })

  it('says a time in plain words', () => {
    expect(
      [0, 1, 30, 60, 90, hours(36), days(1), days(7)].map(goesOut)
    ).toEqual([
      'right away',
      'after 1 minute',
      'after 30 minutes',
      'after 1 hour',
      'after 1 hour 30 minutes',
      'after 36 hours',
      'after 1 day',
      'after 7 days'
    ])
    expect(emailAt('cart', 36)).toBe('36 hours')
    expect(emailAt('cart', 48)).toBe('Day 2')
    expect(emailAt('cart', 1, 20)).toBe('1 hour 20 minutes')
    expect(emailAt('cart', 24, 2)).toBe('24 hours 2 minutes')
    expect(emailAt('cart', 2405)).toBe('100 days 5 hours')
    expect(emailAt('cart', 0, 30)).toBe('30 min')
  })
})

describe('what Claude is told then', () => {
  const step = (over: object) =>
    flowStepSchema.parse({
      flow: '00000000-0000-4000-8000-000000000009',
      kind: 'welcome',
      position: 3,
      of: 3,
      waitHours: 48,
      waitMinutes: 0,
      texts: true,
      ...over
    })
  const lead = { id: 'p', title: 'Mat', url: 'https://a.example/p', price: '' }

  it('the new time, and its place without the ones taken out', () => {
    const now = step({ waitHours: 72, removed: [1] })
    expect(flowStepOf({ journeyFlow: now })?.removed).toEqual([1])
    const brief = flowStepBrief(now, lead as never)
    expect(brief).toMatchObject({ email: 1, of: 1 })
    expect(brief.sent).toMatch(/^3 days after/)
    expect(brief.sent_note).toMatch(/owner chose this time/)
    const text = flowTextBrief(
      step({ position: 4, waitHours: 120, removed: [1] })
    )
    expect(text).toMatchObject({ message: 3, of: 3 })
    expect(text).not.toHaveProperty('sent_note')
  })
})
