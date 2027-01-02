import { describe, expect, it } from 'vitest'
import { setupFixture } from '@/tests/fixtures/campaign-setup'
import { referenceBrief } from './setup-defaults'
import { heardEmailSchema, type HeardEmail } from './contracts'
import {
  askAgain,
  asText,
  byHand,
  detailDone,
  answersFrom,
  applyHeard,
  freshLetter,
  fullLog,
  isSendChat,
  keepIdea,
  nextQuestion,
  noAnswers,
  questionText,
  sendContext,
  typedMessage,
  sendSeed,
  usableAnswers,
  withoutProducts,
  type SendAnswers
} from './send-brief'

const products = [{ id: 'balm', title: 'Tallow Balm' }]
const sale: SendAnswers = {
  ...noAnswers,
  topic: 'sale',
  productIds: ['balm'],
  offer: 'WINTER10',
  audience: 'Engaged90',
  date: '2027-01-05'
}
const all = fullLog([], sale)
const store = {
  products,
  audiences: [{ id: 'Engaged90', label: 'Engaged 90 days' }],
  offers: [{ code: 'WINTER10', percent: 10 }]
}
const quiet: HeardEmail = {
  products: [],
  offer: null,
  message: null,
  audience: null,
  date: null,
  time: null
}
describe('the brief of one email', () => {
  it('does not take "A sale" as a brief, and asks one thing at a time', () => {
    expect(nextQuestion([], noAnswers)).toBe('topic')
    expect(nextQuestion([{ answer: 'topic' }], sale)).toBe('products')
    expect(nextQuestion(all, sale)).toBeUndefined()
  })
  it('asks what the deal is when a sale has no code', () => {
    expect(nextQuestion(all, { ...sale, offer: null })).toBe('message')
    expect(
      nextQuestion(all, { ...sale, offer: null, message: 'Lower prices' })
    ).toBeUndefined()
    expect(
      nextQuestion(all, { ...sale, topic: 'new', offer: null })
    ).toBeUndefined()
  })
  it('asks again for an answer the store can no longer offer', () => {
    const now = usableAnswers(sale, { products: [], audiences: [], offers: [] })
    expect(nextQuestion(all, now)).toBe('products')
    expect(now.offer).toBeUndefined()
  })
  it('takes over what GROS heard, and asks only for the rest', () => {
    const heard = applyHeard(
      noAnswers,
      [{ from: 'you', text: 'winter sale on the balm' }],
      {
        ...quiet,
        title: 'Winter sale',
        message: 'Winter sale on the balm.',
        products: ['tallow balm', 'Made up product'],
        offer: 'SAVE50',
        audience: 'Engaged 90 days',
        date: '2020-01-01',
        format: 'design',
        ask: [{ about: 'offer', question: 'Which code gives it?', options: [] }]
      },
      store,
      '2026-12-29',
      true
    )
    expect(heard.answers).toMatchObject({
      topic: null,
      productIds: ['balm'],
      offer: undefined,
      audience: 'Engaged90',
      date: null
    })
    expect(nextQuestion(heard.log, heard.answers)).toBe('offer')
    expect(questionText('offer', heard.answers)).toBe('Which code gives it?')
    // A plain email needs no code, and its day is shown at the end.
    expect(
      nextQuestion(heard.log, { ...heard.answers, plan: [] })
    ).toBeUndefined()
  })
  it('takes his typed answer to the question on screen, and asks again what he changes', () => {
    const typed = applyHeard(
      sale,
      [{ answer: 'topic' }, { answer: 'products' }],
      { ...quiet, offer: 'none' },
      store,
      '2026-12-29',
      true
    )
    expect(typed.answers.offer).toBeNull()
    expect(nextQuestion(typed.log, typed.answers)).toBe('message')
    const later = applyHeard(
      sale,
      all,
      { ...quiet, offer: 'none', message: 'Lower prices' },
      store,
      '2026-12-29',
      false
    )
    expect(later.changed).toEqual(['offer', 'message'])
    expect(nextQuestion(later.log, later.answers)).toBe('offer')
  })
  it('starts the card of a new code with only what he said (OFFER-CODES-001)', () => {
    const hear = (text: string, new_code: HeardEmail['new_code']) =>
      applyHeard(
        sale,
        [...all, { from: 'you', text }],
        { ...quiet, new_code },
        store,
        '2026-12-29',
        true
      )
    const code = { code: 'NEW YEAR15', percent: 15, last_day: '2027-01-31' }
    const heard = hear('make a new code for 15% off until january 31', code)
    expect(heard.answers.newCode).toEqual({
      code: 'NEWYEAR15',
      percent: '15',
      expires: '2027-01-31'
    })
    // The old code is gone and nothing is chosen until he makes the new one.
    expect(heard.answers.offer).toBeUndefined()
    expect(nextQuestion(heard.log, heard.answers)).toBe('offer')
    // Another name keeps the percent and the last day he gave.
    const renamed = applyHeard(
      heard.answers,
      [...heard.log, { from: 'you', text: 'call it HAPPY15' }],
      {
        ...quiet,
        new_code: { code: 'HAPPY15', percent: null, last_day: null }
      },
      store,
      '2026-12-29',
      true
    )
    expect(renamed.answers.newCode).toEqual({
      code: 'HAPPY15',
      percent: '15',
      expires: '2027-01-31'
    })
    expect(sendContext(heard.answers, store, '')).toContain('NEWYEAR15')
    const other = applyHeard(
      heard.answers,
      heard.log,
      { ...quiet, offer: 'WINTER10' },
      store,
      '2026-12-29',
      true
    )
    expect(other.answers.newCode).toBeUndefined()
    // A number that is no percent, a percent he never wrote and a day that is over stay empty.
    expect(
      hear('make a new code, we open january 15', {
        ...code,
        percent: 15,
        last_day: '2020-01-01'
      }).answers.newCode
    ).toEqual({ code: 'NEWYEAR15', percent: '', expires: '' })
    // An email in his own words asks for it too, whatever GROS plans.
    const own = applyHeard(
      noAnswers,
      [{ from: 'you', text: 'happy new year with a new code for 15% off' }],
      {
        ...quiet,
        title: 'Happy New Year',
        message: 'Hi',
        new_code: code,
        ask: []
      },
      store,
      '2026-12-29',
      true
    )
    expect(nextQuestion(own.log, own.answers)).toBe('offer')
    expect(questionText('offer', own.answers)).toBe('Is this new code right?')
  })
  it('tells GROS whether the app can make a code, and the most he allows', () => {
    const says = (more: object) =>
      sendContext(sale, { ...store, ...more }, 'Which offer?')
    expect(says({ storeCodes: 'make', maxDiscountPercent: 20 })).toMatch(
      /New codes: the app can make .*The most he allows: 20% off\./
    )
    expect(says({ storeCodes: 'connect' })).toMatch(
      /can not make one until his Shopify store is connected.*no discount\./
    )
    expect(says({})).toMatch(/can not make one\. He makes it in his store/)
  })
  it('understands an apology: no product, no code, and not asked twice', () => {
    const heard = applyHeard(
      noAnswers,
      [],
      {
        ...quiet,
        title: 'Sorry for late Christmas orders',
        message: 'Christmas orders can take until Friday, January 8 to arrive.',
        who: 'Bought between December 20 and 27, 2026',
        format: 'text',
        ask: []
      },
      store,
      '2026-12-29',
      true
    )
    const answers = keepIdea(noAnswers, heard.answers)
    expect(nextQuestion(heard.log, answers)).toBe('audience')
    expect(questionText('audience', answers)).toBe(
      'I’ll check the existing audiences for “Bought between December 20 and 27, 2026”.'
    )
    const done = { ...answers, audience: 'Engaged90', date: '2026-12-30' }
    expect(sendSeed(done, products, null)).toMatchObject({
      title: 'Sorry for late Christmas orders',
      brief: 'Christmas orders can take until Friday, January 8 to arrive.',
      channel: 'email_text',
      productIds: [],
      offerCode: null,
      messageOnly: true
    })
    const log = fullLog(heard.log, done)
    expect(nextQuestion(log, done)).toBeUndefined()
    // Built in a design after all: still no product needed (GROS-ASK-005).
    const designed = { ...done, channel: 'email_design' as const }
    expect(nextQuestion(log, designed)).toBeUndefined()
    expect(sendSeed(designed, products, 'design')).toMatchObject({
      channel: 'email_design',
      productIds: [],
      messageOnly: true,
      reference: 'design'
    })
  })
  it('asks about a discount once, before who gets it, and carries his code (GROS-ASK-003)', () => {
    const ask = 'Do you want to give them a discount, to say sorry?'
    const said: HeardEmail = {
      ...quiet,
      message: 'Orders can take until January 15 to arrive.',
      who: 'Ordered from December 20, 2026 onward',
      format: 'text',
      ask: [{ about: 'offer', question: ask, options: [] }]
    }
    const heard = applyHeard(noAnswers, [], said, store, '2026-12-29', true)
    expect(heard.answers).toMatchObject({
      channel: 'email_text',
      offer: undefined
    })
    // GROS makes the segment meanwhile.
    expect(nextQuestion(heard.log, heard.answers)).toBe('offer')
    expect(questionText('offer', heard.answers)).toBe(ask)
    const gave = {
      ...heard.answers,
      offer: 'WINTER10',
      audience: 'Engaged90',
      date: '2026-12-30'
    }
    const done = [
      ...heard.log,
      { answer: 'offer' as const },
      { answer: 'audience' as const }
    ]
    // Its day is shown with the written email, never asked.
    expect(nextQuestion(done, gave)).toBeUndefined()
    expect(sendSeed(gave, products, null)).toMatchObject({
      offerCode: 'WINTER10',
      messageOnly: true
    })
    const no = applyHeard(
      { ...gave, offer: null },
      done,
      { ...said, who: null },
      store,
      '2026-12-29',
      true
    )
    expect(nextQuestion(no.log, no.answers)).toBeUndefined()
    // A code that ends too soon is asked about, never dropped in silence.
    expect(
      nextQuestion(
        done,
        usableAnswers({ ...gave, plan: [] }, { ...store, offers: [] })
      )
    ).toBe('offer')
  })
  it('asks again when the product he chose is gone, never makes it an email about none', () => {
    const mine: SendAnswers = {
      ...sale,
      topic: null,
      title: 'Balm news',
      message: 'Our balm is softer now.',
      channel: 'email_design'
    }
    const now = usableAnswers(mine, { ...store, products: [] })
    expect(nextQuestion(fullLog([], mine), now)).toBe('products')
  })
  it('lets GROS decide text or designed, and writes again only what changed', () => {
    const text = applyHeard(
      noAnswers,
      [],
      {
        ...quiet,
        title: 'A note on our balm',
        products: ['Tallow Balm'],
        format: 'text'
      },
      store,
      '2026-12-29',
      true
    )
    expect(text.answers).toMatchObject({
      channel: 'email_text',
      productIds: ['balm']
    })
    const letter = {
      subject: 'Sorry',
      preheader: '',
      body: ['Sorry.'],
      signoff: 'Warmly,',
      signature: 'Us',
      links: []
    }
    const reading: SendAnswers = {
      ...asText({ ...noAnswers, message: 'Late.' }),
      audience: 'Engaged90',
      letter
    }
    const hear = (said: Partial<HeardEmail>) =>
      applyHeard(
        reading,
        fullLog([], reading),
        { ...quiet, ...said },
        store,
        '2026-12-29',
        true
      )
    expect(hear({ rewrite: 'Make it shorter' })).toMatchObject({
      changed: [],
      rewrite: 'Make it shorter',
      answers: { letter }
    })
    expect(hear({ date: '2027-01-02' }).answers.letter).toEqual(letter)
    const other = hear({ message: 'Later still.', rewrite: 'Say when' })
    expect(other.answers.letter).toBeUndefined()
    // The new words are written with his wish in them.
    expect(other.rewrite).toBe('Say when')
    // Asked as a question, or with another day, it still counts.
    expect(
      applyHeard(
        reading,
        fullLog([], reading),
        { ...quiet, date: '2027-01-02', rewrite: 'Make it shorter' },
        store,
        '2026-12-29',
        false
      )
    ).toMatchObject({ rewrite: 'Make it shorter', answers: { letter } })
    // A card he changes himself: the old words never go with a new code.
    expect(
      freshLetter(reading, { ...reading, offer: 'WINTER10' }).letter
    ).toBeUndefined()
    expect(
      freshLetter(reading, { ...reading, audience: 'Other' }).letter
    ).toEqual(letter)
    expect(hear({ format: 'design' })).toMatchObject({
      restyled: true,
      answers: { channel: 'email_design', letter: undefined }
    })
  })
  it('keeps his message a message when he looked at designs first', () => {
    const mine: SendAnswers = {
      ...sale,
      topic: null,
      message: 'Sorry, orders arrive by Friday, January 8.',
      channel: 'email_design'
    }
    expect(
      sendSeed(asText(withoutProducts(mine)), products, null)
    ).toMatchObject({
      channel: 'email_text',
      productIds: [],
      // GROS-ASK-003: a code he chose for them stays.
      offerCode: 'WINTER10',
      messageOnly: true
    })
    // His words also lead a letter about a product.
    expect(sendSeed(asText(mine), products, null)).toMatchObject({
      productIds: ['balm'],
      messageOnly: true
    })
    expect(sendSeed(sale, products, null)).not.toHaveProperty('messageOnly')
  })
  it('starts clean when he wants another email after all', () => {
    const before: SendAnswers = {
      ...asText({ ...sale, topic: null }),
      title: 'Sorry',
      message: 'Sorry, orders arrive by Friday, January 8.',
      asked: ['Which orders are late?']
    }
    for (const was of [before, { ...sale, title: 'Meet Tallow Balm' }]) {
      const heard = applyHeard(
        was,
        fullLog([], was),
        {
          ...quiet,
          new_email: true,
          title: 'Open day',
          message: 'We open our studio on Saturday, January 16.',
          format: 'text',
          ask: []
        },
        store,
        '2026-12-29',
        true
      )
      expect(heard.answers).toMatchObject({
        topic: null,
        title: 'Open day',
        productIds: [],
        offer: undefined,
        audience: '',
        asked: [],
        date: '2027-01-05'
      })
      expect(nextQuestion(heard.log, heard.answers)).toBe('audience')
    }
  })
  it('does not take a question to GROS as an answer', () => {
    const heard = applyHeard(
      { ...noAnswers, message: 'A sale.' },
      [{ answer: 'topic' }, { answer: 'message' }],
      { ...quiet, products: ['Tallow Balm'] },
      store,
      '2026-12-29',
      false
    )
    expect(heard.answers.productIds).toEqual(['balm'])
    expect(nextQuestion(heard.log, heard.answers)).toBe('products')
  })
  it('takes his first words as the email, also when they end in a question', () => {
    const heard = applyHeard(
      noAnswers,
      [],
      {
        ...quiet,
        title: 'Happy New Year',
        message: 'Happy New Year!',
        offer: 'none',
        format: 'design',
        ask: []
      },
      store,
      '2026-12-29',
      false
    )
    // What it says is clear. A discount he only asked about stays open.
    expect(nextQuestion(heard.log, heard.answers)).toBe('offer')
  })
  it('never asks for a product GROS does not need, also for a design', () => {
    const heard = applyHeard(
      noAnswers,
      [],
      {
        ...quiet,
        title: 'Open day',
        message: 'We open our studio on January 16.',
        format: 'design',
        ask: []
      },
      store,
      '2026-12-29',
      true
    )
    expect(heard.answers.channel).toBe('email_design')
    expect(nextQuestion(heard.log, heard.answers)).toBe('audience')
  })
  it('takes typed words as the message, but not a wish or a question', () => {
    expect(typedMessage('Ends Sunday.', false)).toBe('Ends Sunday.')
    expect(typedMessage('no', false)).toBe('')
    expect(typedMessage('no', true)).toBe('no')
    expect(typedMessage('Change the date to Friday', false)).toBeNull()
    expect(typedMessage('is that a good day?', false)).toBeNull()
  })
  it('gives GROS his answers and the store’s own names within one message', () => {
    const many = Array.from({ length: 200 }, (_, i) => ({
      id: `p${i}`,
      title: `Product with a fairly long name ${i}`
    }))
    const context = sendContext(
      sale,
      { ...store, products: [...products, ...many] },
      'Which offer?'
    )
    expect(isSendChat(context)).toBe(true)
    expect(isSendChat('Help me with one email')).toBe(false)
    expect(context).toContain('WINTER10 (10% off)')
    expect(context).toContain('"products":["Tallow Balm"]')
    expect(context.length).toBeLessThan(4500)
  })
  it('carries only his answers into Check, and his changes back', () => {
    const answers = { ...sale, message: 'Ends Sunday.' }
    const seed = sendSeed(answers, products, 'design')
    expect(seed).toMatchObject({
      mode: 'single',
      title: 'A sale: Tallow Balm',
      brief: 'A sale. Ends Sunday.',
      offerCode: 'WINTER10',
      productIds: ['balm'],
      reference: 'design'
    })
    const input = { ...setupFixture, ...seed, offerCode: null }
    expect(answersFrom(answers, input)).toEqual({ ...answers, offer: null })
    expect(
      answersFrom(answers, { ...input, brief: 'Other words' }).message
    ).toBe('Other words')
  })
  it('never shows GROS’s own words for an emptied brief', () => {
    const input = { ...setupFixture, brief: referenceBrief }
    expect(answersFrom(sale, input).message).toBe('')
  })
  it('gives a text email no design', () => {
    expect(
      sendSeed({ ...sale, channel: 'email_text' }, products, 'design').reference
    ).toBeNull()
  })
  it('drops the name of an idea once its products change', () => {
    const idea = { ...sale, title: 'Meet Tallow Balm', who: 'Bought soap' }
    const input = { ...setupFixture, productIds: ['balm'] }
    expect(answersFrom(idea, input).title).toBe('Meet Tallow Balm')
    const other = answersFrom(idea, { ...input, productIds: ['soap'] })
    expect(other.title).toBeUndefined()
    expect(other.who).toBeUndefined()
  })
})

/**
 * GROS-ASK-004: any campaign, never one from a list. These are made-up answers
 * of GROS: they show that the chat carries whatever it plans.
 */
describe('any campaign', () => {
  const detail = (question: string, options: string[] = []) => ({
    about: 'detail' as const,
    question,
    options
  })
  const about = (
    about: 'products' | 'offer' | 'audience' | 'date',
    question: string
  ) => ({ about, question, options: [] })
  const campaigns: [
    string,
    Partial<HeardEmail>,
    ReturnType<typeof nextQuestion>[]
  ][] = [
    [
      'an open day',
      {
        message: 'We open our studio on Saturday, January 16.',
        format: 'text',
        ask: [
          detail('Where is it, and from what time?'),
          about('audience', 'Who should we invite?')
        ]
      },
      ['detail', 'audience']
    ],
    [
      'a survey',
      {
        message: 'We would love to hear what you think of us.',
        format: 'text',
        ask: [detail('What is the link to the survey?')]
      },
      ['detail', 'audience']
    ],
    [
      'a sale on everything',
      {
        message: '20% off everything until Sunday, January 3.',
        format: 'design',
        ask: [
          about('offer', 'Which code gives them the 20%?'),
          about('products', 'Which products should we show first?')
        ]
      },
      ['offer', 'products', 'audience']
    ],
    [
      'a recall',
      {
        message: 'One batch is not right. Please stop using it.',
        who: 'Bought the lavender balm',
        format: 'text',
        ask: [
          detail('How can they see if theirs is from that batch?'),
          detail('What do you do for them?', ['Full refund', 'A new one'])
        ]
      },
      ['detail', 'detail', 'audience']
    ],
    [
      'higher prices',
      {
        message: 'Our prices go up on February 1.',
        format: 'text',
        audience: 'Engaged 90 days',
        ask: [about('date', 'It starts February 1. When should they know?')]
      },
      ['date']
    ],
    [
      'a founder’s story, all said at once',
      {
        message: 'Five years ago I made the first balm in my kitchen.',
        format: 'text',
        audience: 'Engaged 90 days',
        ask: []
      },
      []
    ],
    [
      'a launch',
      {
        message: 'Our new balm is here.',
        products: ['Tallow Balm'],
        format: 'design',
        audience: 'Engaged 90 days',
        ask: [detail('What makes it special?')]
      },
      ['detail']
    ]
  ]
  it.each(campaigns)(
    'asks what %s needs, in GROS’s order',
    (name, said, asks) => {
      const parsed = heardEmailSchema.parse({ ...quiet, title: name, ...said })
      const heard = applyHeard(noAnswers, [], parsed, store, '2026-12-29', true)
      let answers = heard.answers
      let log = heard.log
      const got: ReturnType<typeof nextQuestion>[] = []
      for (let q = nextQuestion(log, answers); q;) {
        got.push(q)
        if (q === 'detail') answers = detailDone(answers)
        else {
          answers = {
            ...answers,
            ...{
              topic: {},
              message: {},
              products: { productIds: ['balm'] },
              offer: { offer: 'WINTER10' },
              audience: { audience: 'Engaged90' },
              date: { date: '2027-01-20' }
            }[q]
          }
          log = [...log, { answer: q }]
        }
        q = nextQuestion(log, answers)
      }
      expect(got).toEqual(asks)
      expect(sendSeed(answers, products, null)).toMatchObject({
        title: name,
        brief: said.message,
        channel: said.format === 'text' ? 'email_text' : 'email_design',
        messageOnly: true
      })
    }
  )
  const hear = (
    answers: SendAnswers,
    said: Partial<HeardEmail>,
    log = fullLog([], answers)
  ) =>
    applyHeard(answers, log, { ...quiet, ...said }, store, '2026-12-29', true)
  it('asks what he means before anything else when it is not clear', () => {
    const hey = applyHeard(
      noAnswers,
      [],
      { ...quiet, ask: [detail('What is on your mind?')] },
      store,
      '2026-12-29',
      true
    )
    expect(nextQuestion(hey.log, hey.answers)).toBe('detail')
    // Skipped: back to the open question, with no list of kinds.
    expect(nextQuestion(hey.log, detailDone(hey.answers))).toBe('topic')
  })
  it('never asks the same thing twice, nor without end', () => {
    let answers: SendAnswers = { ...noAnswers, message: 'Come and see us.' }
    for (const n of [1, 2, 3, 4, 5]) {
      const { answers: next } = hear(answers, {
        ask: [detail('Where is it?'), detail(`Question ${n}?`)]
      })
      answers = detailDone(next)
    }
    expect(answers.asked).toEqual([
      'Where is it?',
      'Question 2?',
      'Question 3?',
      'Question 4?'
    ])
    expect(answers.plan).toEqual([])
    const context = sendContext(answers, store, 'Who gets it?')
    expect(context).toContain('Question 4?')
    expect(context).not.toMatch(/topic/i)
  })
  it('keeps its list when he only answers a card, and drops what is answered', () => {
    const answers: SendAnswers = {
      ...noAnswers,
      message: 'Come and see us.',
      channel: 'email_text',
      audience: 'Engaged90',
      plan: [detail('Where is it?')]
    }
    expect(hear(answers, { time: '09:00' }).answers.plan).toHaveLength(1)
    const planned = hear(
      { ...answers, offer: null },
      { ask: [about('offer', 'A discount?')] },
      [
        { answer: 'topic' },
        { answer: 'message' },
        { answer: 'audience' },
        { answer: 'offer' }
      ]
    )
    expect(nextQuestion(planned.log, planned.answers)).toBeUndefined()
  })
  it('lets him go on by hand with his own words', () => {
    const answers = byHand(noAnswers, 'we open our studio on Jan 16')
    const log = [{ answer: 'topic' as const }, { answer: 'message' as const }]
    expect(answers.message).toBe('we open our studio on Jan 16')
    expect(nextQuestion(log, answers)).toBe('products')
    // Without a product it can be a design too (GROS-ASK-005).
    expect(withoutProducts(answers)).toMatchObject({
      channel: answers.channel,
      productIds: []
    })
    expect(nextQuestion(log, withoutProducts(answers))).toBe('offer')
  })
  it('asks again for what he presses Change on, also when GROS did not', () => {
    const answers: SendAnswers = {
      ...noAnswers,
      message: 'Come and see us.',
      channel: 'email_text',
      audience: 'Engaged90',
      date: '2027-01-05'
    }
    const log = fullLog([], answers)
    expect(nextQuestion(log, answers)).toBeUndefined()
    expect(nextQuestion(log, askAgain(answers, 'date'))).toBe('date')
  })
  it('never loses an answer of GROS for a long message, and keeps what fits', () => {
    const long = heardEmailSchema.parse({ ...quiet, message: 'a'.repeat(900) })
    expect(hear(noAnswers, long).answers.message).toHaveLength(600)
  })
  it('is never ready without something to say', () => {
    const vague = applyHeard(
      noAnswers,
      [],
      {
        ...quiet,
        audience: 'Engaged 90 days',
        ask: [detail('What for?'), about('offer', 'Which code?')]
      },
      store,
      '2026-12-29',
      true
    )
    const answers = { ...detailDone(vague.answers), offer: 'WINTER10' }
    expect(nextQuestion([...vague.log, { answer: 'offer' }], answers)).toBe(
      'topic'
    )
  })
  it('keeps a change open until he confirms it, whatever GROS plans next', () => {
    const ready: SendAnswers = {
      ...noAnswers,
      message: 'Come and see us.',
      channel: 'email_text',
      audience: 'Engaged90',
      date: '2027-01-05'
    }
    // "Could we give them 10%?" is a question, not his yes.
    const could = applyHeard(
      ready,
      fullLog([], ready),
      { ...quiet, offer: 'WINTER10' },
      store,
      '2026-12-29',
      false
    )
    expect(nextQuestion(could.log, could.answers)).toBe('offer')
    const later = hear(
      could.answers,
      { message: 'Come and see us at 5 Mill Street.', ask: [] },
      could.log
    )
    expect(nextQuestion(later.log, later.answers)).toBe('offer')
    // The same for a code the store lost.
    const lost = usableAnswers(
      { ...ready, offer: 'WINTER10' },
      { ...store, offers: [] }
    )
    const log = fullLog([], ready)
    const after = hear(lost, { title: 'Hello', ask: [] }, log)
    expect(nextQuestion(after.log, after.answers)).toBe('offer')
  })
})

it('checks actual conditions when GROS also names a plausible existing segment', () => {
  const heard = applyHeard(
    noAnswers,
    [{ from: 'you', text: 'mask customers, excluding recent orders' }],
    {
      ...quiet,
      audience: 'Engaged 90 days',
      who: 'Mask buyers excluding anyone who ordered in the last seven days'
    },
    store,
    '2027-01-02',
    true
  )
  expect(heard.answers.audience).toBe('')
  expect(heard.answers.who).toBe(
    'Mask buyers excluding anyone who ordered in the last seven days'
  )
})
