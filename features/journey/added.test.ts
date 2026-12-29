import { describe, expect, it } from 'vitest'
import { askedFor } from './ask-time'
import {
  flowKinds,
  flowStepSchema,
  isTextStep,
  messagesOf,
  pickAddedLook,
  pickLooks,
  recipes,
  type FlowKind
} from './recipes'
import { brandProducts, flowStepBrief, productsToShow } from './step'
import { flowTextBrief } from './text-step'
import {
  lasting,
  messageName,
  minutesOf,
  newPosition,
  roomFor,
  timesProblem,
  withNew,
  type Timed
} from './times'

/** FLOW-120: the owner adds a message to a flow by chat. */
const plan = (kind: FlowKind, texts = false): Timed[] =>
  messagesOf(kind, texts).map((m, i) => ({
    position: i + 1,
    ...(m.channel === 'text' ? { channel: 'text' as const } : {}),
    waitHours: m.waitHours,
    waitMinutes: m.waitMinutes
  }))
const hours = (n: number) => n * 60
const days = (n: number) => n * 24 * 60
/** Email 1 hour, email day 1. */
const cart = plan('cart')
const cartAsk = (words: string) => askedFor(words, 'cart', cart, 1)
const add = (
  channel: 'email' | 'text',
  minutes: number,
  about: string | null = null
) => ({ do: 'add', channel, minutes, about })

describe('a new message, in the owner’s words', () => {
  it.each([
    ['add a text after 3 days', add('text', days(3))],
    ['Can you add a text after 3 days?', add('text', days(3))],
    ['add sms after 3 days', add('text', days(3))],
    ['Add an SMS message after 20 minutes', add('text', 20)],
    ['add e-mail on day 4', add('email', days(4))],
    ['add an email right away', add('email', 0)],
    ['create a new email 1 week after the start', add('email', days(7))],
    ['send another email after 4 days', add('email', days(4))],
    ['add a second email to this flow after 2 days', add('email', days(2))],
    ['add a short text after an hour and a half', add('text', 90)],
    ['add another email 2 days after email 1', add('email', 2940)],
    ['add a text 2 hours before the second email', add('text', hours(22))],
    ['add a text 1 day after this email', add('text', days(1) + 60)],
    ['add an email 3 days after they add to cart', add('email', days(3))],
    [
      'Add an email after 5 days about how Anna makes our soap.',
      add('email', days(5), 'how Anna makes our soap')
    ],
    [
      'add an email about Our Story after 5 days',
      add('email', days(5), 'Our Story')
    ],
    ['After 3 days, add a text about returns', add('text', days(3), 'returns')],
    [
      'add an email after 5 days about shipping and returns',
      add('email', days(5), 'shipping and returns')
    ],
    [
      'I want a text after 20 minutes that says hello',
      add('text', 20, 'says hello')
    ],
    ['add another text after 3 days', add('text', days(3))],
    ['send a second email after 3 days', add('email', days(3))],
    ['send customers an email after 5 days', add('email', days(5))],
    ['add an email after 3 days to the flow', add('email', days(3))],
    ['add an email after 3 days in this flow', add('email', days(3))],
    [
      'add an email after 3 days to my flow about returns',
      add('email', days(3), 'returns')
    ],
    [
      'Add an email after 5 days to say thank you',
      add('email', days(5), 'say thank you')
    ],
    [
      'add a text after 1 day to say thanks!',
      add('text', days(1), 'say thanks')
    ],
    [
      'add an email after 5 days about our 1,000 five-star reviews, please',
      add('email', days(5), 'our 1,000 five-star reviews')
    ],
    [
      'Add an SMS after 1 day about Anna and our SMS club',
      add('text', days(1), 'Anna and our SMS club')
    ],
    [
      'add an email after 5 days about how skin feels after 2 weeks',
      add('email', days(5), 'how skin feels after 2 weeks')
    ],
    ['add an email 2 days after the last one', add('email', days(3))],
    ['add an email to go out after 3 days', add('email', days(3))],
    [
      'add an email to go out after 3 days about sizes',
      add('email', days(3), 'sizes')
    ],
    ['add an email to send after 5 days', add('email', days(5))],
    ['add an email to my customers after 5 days', add('email', days(5))],
    [
      'i want add one more email after 5 days about delivery',
      add('email', days(5), 'delivery')
    ],
    ['i would like one more email after 5 days', add('email', days(5))],
    ['add mail after 3 days', add('email', days(3))],
    ['in 5 days add email about sizes', add('email', days(5), 'sizes')],
    [
      'add an email after 5 days: our factory',
      add('email', days(5), 'our factory')
    ],
    [
      'add an email after 5 days - about our factory',
      add('email', days(5), 'our factory')
    ],
    ['1 day after email 2, add a text', add('text', days(2))],
    [
      'add an email after 5 days about sizes to this flow',
      add('email', days(5), 'sizes')
    ],
    [
      'add an email after 5 days about soap, in 3 colors',
      add('email', days(5), 'soap, in 3 colors')
    ],
    [
      'add an email 3 days after they add to cart to say hi',
      add('email', days(3), 'say hi')
    ],
    [
      'add a second email to remind them after 3 days',
      add('email', days(3), 'remind them')
    ],
    [
      'add a thank you email after 5 days',
      add('email', days(5), 'thank you email')
    ],
    [
      'add a reminder text after 1 day 2 hours',
      add('text', hours(26), 'reminder text')
    ]
  ])('understands “%s”', (words, asked) => {
    expect(cartAsk(words)).toEqual(asked)
  })

  it.each([
    'add a text under the photo',
    'add a text after the photo',
    'add a text that says free returns',
    'add a text about shipping',
    'add a text: free returns after 30 days',
    'add a text saying we ship after 3 days',
    'add a line of text that says ships in 3 days',
    'add a bold text',
    'add an email address',
    'add an email address after the photo',
    'add a link to the email after 3 days',
    'add a photo after 3 days',
    'make a text bigger',
    'write a text for the button',
    'add text to the photo immediately',
    'add a text to the button right away',
    'add a text to the email after 3 days',
    'add a text to say we ship after 3 days',
    'write a text about how skin feels after 2 weeks',
    'Can I add an email after 5 days?',
    'send a test email right away',
    'should we add a text after 3 days?'
  ])('leaves “%s” to the open email', (words) => {
    expect(cartAsk(words)).toEqual({ do: 'claude' })
  })

  it.each([
    ['add an email', /how long after the start.*“add an email after 2 days”/],
    ['add an email about our story', /“add an email after 2 days”/],
    ['add a text', /“add a text after 2 days”/],
    ['add an email at the end', /“add an email after 2 days”/],
    ['add a text between email 1 and email 2', /“add a text after 2 hours”/],
    ['add an email before the second email', /“add an email after 2 hours”/],
    ['add an email on Monday', /not a weekday/],
    ['add an email 3 days before email 1', /nothing can go out that long/],
    ['add an email 2 days after email 5', /there is no email 5/],
    ['add a message after 3 days', /An email or a text\?/],
    ['add a reminder after 3 days', /“add an email after 3 days”/],
    ['add two emails after 3 days', /one message at a time/],
    [
      'add a text after 3 days and an email after 5 days',
      /one message at a time/
    ],
    ['add an email after 5 days and remove email 2', /one at a time/],
    [
      'add an email after 5 days about returns, remove email 2',
      /one at a time/
    ],
    ['Add an email after 2 days\nShorter words', /one at a time/],
    ['Shorter words\nAdd an email after 2 days', /one at a time/],
    [
      'add an email after 5 days about us and after 10 days about returns',
      /one message at a time/
    ],
    ['add an email after 3 days, then a text after 4 days', /one message at a/],
    ['add an email after 3 days on Monday about Anna', /not a weekday/],
    ['add an email the next day', /not a weekday/],
    ['add an email to email 2 after 5 days', /after 5 days about …/],
    ['send an email to me after 5 minutes', /./],
    ['add an email about free delivery in 3 days', /how long after the start/],
    ['add an email to say we ship in 2 days', /how long after the start/],
    ['add an email after 5 days for VIP customers', /after 5 days about …/],
    ['add an email with reviews after 5 days', /after 5 days about …/],
    ['add an sms with a link after 5 hours', /a text after 5 hours about …/],
    [
      'we need an email after 5 days for people who not buy',
      /after 5 days about …/
    ],
    ['add a text about free returns after 30 days', /say first when it goes/],
    ['add another email 2 days after that', /how long after the start/],
    ['add another email 3 days later', /how long after the start/],
    ['add an email 2 days after the previous email', /how long after the/],
    [`add an email after 5 days about ${'wool '.repeat(70)}`, /at most 300/]
  ])('says what is missing in “%s”', (words, why) => {
    const asked = cartAsk(words)
    expect(asked).toEqual({ do: 'say', words: expect.stringMatching(why) })
  })

  it.each([
    ['send second email after 3 days', days(3)],
    ['send last email after 5 days', days(5)],
    ['send final email after 4 days', days(4)],
    ['make second email after 3 days', days(3)]
  ])('still moves with “%s”', (words, minutes) => {
    expect(cartAsk(words)).toEqual({ do: 'time', position: 2, minutes })
  })

  it('adds nothing for “send email after 2 days”, nor for a test', () => {
    expect(cartAsk('send email after 2 days').do).toBe('say')
    expect(cartAsk('send a test email after 5 minutes').do).toBe('say')
  })

  it('offers only a message that can really be added, in words it knows', () => {
    for (const kind of flowKinds)
      for (const channel of ['email', 'text'] as const) {
        const room = roomFor(kind, plan(kind), channel)
        if (room === null) continue
        const words = `Add ${channel === 'text' ? 'a text' : 'an email'} after ${lasting(room)}`
        expect(askedFor(words, kind, plan(kind), 1), words).toEqual(
          add(channel, room)
        )
        expect(room).toBeGreaterThan(minutesOf(plan(kind).at(-1)!))
      }
    expect(roomFor('cart', cart, 'email')).toBe(days(2))
  })
})

describe('where it can stand', () => {
  const problem = (
    kind: FlowKind,
    messages: Timed[],
    channel: 'email' | 'text',
    minutes: number
  ) => timesProblem(kind, withNew(messages, channel, minutes), newPosition)

  it('stands where its time puts it, and is counted there', () => {
    const all = withNew(cart, 'email', hours(4))
    expect(all.map((m) => m.position)).toEqual([1, newPosition, 2])
    expect(all.map((m) => messageName(m, all))).toEqual([
      'Email 1',
      'Email 2',
      'Email 3'
    ])
    expect(problem('cart', cart, 'email', hours(4))).toBeNull()
  })

  it('keeps the rules of the flow', () => {
    expect(problem('cart', cart, 'text', days(3))).toMatch(/first 48 hours/)
    expect(problem('cart', plan('cart', true), 'text', days(1) + 60)).toMatch(
      /only one text about a cart/
    )
    expect(problem('cart', cart, 'email', days(30))).toMatch(/within 30 days/)
    expect(problem('restock', plan('restock'), 'text', 60)).toBeNull()
    expect(problem('winback', plan('winback'), 'email', days(10))).toMatch(
      /45 days or more/
    )
    const six = Array.from({ length: 6 }, (_, i) => ({
      position: i + 1,
      waitHours: i + 1
    }))
    expect(problem('cart', six, 'email', days(2))).toMatch(/6 messages at most/)
  })
})

describe('what Claude is told about it', () => {
  const step = (over: object) =>
    flowStepSchema.parse({
      flow: '00000000-0000-4000-8000-000000000009',
      kind: 'cart',
      position: 3,
      of: 3,
      waitHours: 72,
      nth: 3,
      own: { nth: 3, of: 3 },
      added: { channel: 'email', about: 'how Anna makes it' },
      ...over
    })
  const lead = { id: 'p', title: 'Mat', url: 'https://a.example/p', price: '' }

  it('the owner’s wish, its place and what the others are about', () => {
    const brief = flowStepBrief(step({}), lead as never)
    expect(brief).toMatchObject({
      email: 3,
      of: 3,
      purpose: 'How Anna makes it',
      owner_wish: 'how Anna makes it',
      other_messages: messagesOf('cart').map((m) => m.step.title),
      sent_note: expect.stringContaining('owner chose this time')
    })
    expect(brief.sent).toMatch(/^3 days after/)
    // A cart email still shows the reader's own product.
    expect(brief.cart_block?.required).toBe(true)
  })

  it('leaves out what was taken out, and names other added ones', () => {
    const brief = flowStepBrief(
      step({ removed: [1], beside: ['returns'] }),
      lead as never
    )
    expect(brief).toHaveProperty('other_messages', ['Common doubts', 'returns'])
  })

  it('a text as a text, also in a flow built with emails only', () => {
    const text = step({
      nth: 2,
      own: { nth: 1, of: 1 },
      added: { channel: 'text', about: null }
    })
    expect(isTextStep(text)).toBe(true)
    expect(isTextStep(step({}))).toBe(false)
    expect(flowTextBrief(text)).toMatchObject({
      message: 2,
      of: 3,
      purpose: 'A text you added',
      owner_wish: null
    })
  })

  it('nothing new for the messages of the plan', () => {
    const planned = step({ position: 2, waitHours: 24, added: undefined })
    const brief = flowStepBrief(planned, lead as never)
    expect(brief).not.toHaveProperty('owner_wish')
    expect(brief).not.toHaveProperty('sent_note')
    expect(brief).not.toHaveProperty('other_messages')
    // But they do not say again what an added one says.
    const beside = flowStepBrief(
      step({ position: 2, waitHours: 24, added: undefined, beside: ['tea'] }),
      lead as never
    )
    expect(beside).toHaveProperty('other_messages', ['tea'])
    expect(beside).not.toHaveProperty('owner_wish')
    expect(brief).toMatchObject({ email: 3, of: 3, purpose: 'Common doubts' })
  })

  it('a few products for an email about the brand, none of them needed', () => {
    const email = step({ kind: 'welcome' })
    expect(brandProducts(email)).toBe(3)
    expect(productsToShow(email)).toBe('none')
  })

  it('that a back in stock email after days does not go out at once', () => {
    const { sent } = flowStepBrief(step({ kind: 'restock' }), lead as never)
    expect(sent).toMatch(/^3 days after the product they asked for is back/)
  })
})

it('gives an added email a look of its own', () => {
  const looks = ['a', 'b', 'c', 'd'].map((id, i) => ({
    id,
    emailType: recipes.cart.emailTypes[0]!,
    role: 'follow_up',
    quality: 9 - i
  }))
  const plan = pickLooks('cart', looks)!
  const first = pickAddedLook('cart', looks, plan)!
  const second = pickAddedLook('cart', looks, [...plan, first])!
  expect(new Set([...plan, first, second]).size).toBe(4)
  // The first one went out of the flow, so its look is free again.
  expect(pickAddedLook('cart', looks, [...plan, second])).toBe(first)
  expect(pickAddedLook('cart', [], [])).toBeNull()
})
