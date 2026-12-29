import { describe, expect, it } from 'vitest'
import { setupFixture } from '@/tests/fixtures/campaign-setup'
import { referenceBrief } from './setup-defaults'
import type { HeardEmail } from './contracts'
import {
  asText,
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
  withTopic,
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
  topic: null,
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
        topic: 'sale',
        products: ['tallow balm', 'Made up product'],
        offer: 'SAVE50',
        audience: 'Engaged 90 days',
        date: '2020-01-01'
      },
      store,
      '2026-12-29',
      true
    )
    expect(heard.answers).toMatchObject({
      topic: 'sale',
      productIds: ['balm'],
      offer: undefined,
      audience: 'Engaged90',
      date: null
    })
    expect(nextQuestion(heard.log, heard.answers)).toBe('offer')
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
  it('understands an apology: no product, no code, and not asked twice', () => {
    const heard = applyHeard(
      noAnswers,
      [],
      {
        ...quiet,
        topic: 'update',
        title: 'Sorry for late Christmas orders',
        message: 'Christmas orders can take until Friday, January 8 to arrive.',
        who: 'Bought between December 20 and 27, 2026'
      },
      store,
      '2026-12-29',
      true
    )
    const answers = keepIdea(noAnswers, heard.answers)
    expect(answers).toMatchObject({
      topic: 'update',
      channel: 'email_text',
      title: 'Sorry for late Christmas orders',
      productIds: [],
      offer: null
    })
    expect(nextQuestion(heard.log, answers)).toBe('audience')
    expect(questionText('audience', answers)).toBe(
      'No segment matches “Bought between December 20 and 27, 2026” yet. Shall I make it?'
    )
    expect(sendSeed(answers, products, null)).toMatchObject({
      title: 'Sorry for late Christmas orders',
      brief: 'Christmas orders can take until Friday, January 8 to arrive.',
      channel: 'email_text',
      productIds: [],
      offerCode: null
    })
    const done = { ...answers, audience: 'Engaged90', date: '2026-12-30' }
    const log = fullLog(heard.log, done)
    expect(nextQuestion(log, done)).toBeUndefined()
    // Built in a design, or as a sale after all: then it needs a product.
    expect(nextQuestion(log, { ...done, channel: 'email_design' })).toBe(
      'products'
    )
    expect(nextQuestion(log, withTopic(done, 'sale'))).toBe('products')
  })
  it('asks about a discount once, after who gets it, and carries his code (GROS-ASK-003)', () => {
    const ask = 'Do you want to give them a discount, to say sorry?'
    const said = {
      ...quiet,
      topic: 'update' as const,
      message: 'Orders can take until January 15 to arrive.',
      who: 'Ordered from December 20, 2026 onward',
      format: 'text' as const,
      offer_question: ask
    }
    const heard = applyHeard(noAnswers, [], said, store, '2026-12-29', true)
    expect(heard.answers).toMatchObject({
      channel: 'email_text',
      offer: undefined
    })
    expect(nextQuestion(heard.log, heard.answers)).toBe('audience')
    const answers = {
      ...heard.answers,
      audience: 'Engaged90',
      date: '2026-12-30'
    }
    const log = [...heard.log, { answer: 'audience' as const }]
    expect(nextQuestion(log, answers)).toBe('offer')
    expect(questionText('offer', answers)).toBe(ask)
    const gave = { ...answers, offer: 'WINTER10' }
    const done = [...log, { answer: 'offer' as const }]
    // Its day is shown with the written email, never asked.
    expect(nextQuestion(done, gave)).toBeUndefined()
    expect(sendSeed(gave, products, null)).toMatchObject({
      offerCode: 'WINTER10',
      messageOnly: true
    })
    const no = applyHeard(
      { ...answers, offer: null },
      done,
      { ...said, who: null, offer_question: 'Again?' },
      store,
      '2026-12-29',
      true
    )
    expect(nextQuestion(no.log, no.answers)).toBeUndefined()
    // A code that ends too soon is asked about, never dropped in silence.
    expect(
      nextQuestion(
        done,
        usableAnswers(
          { ...gave, offerAsk: undefined },
          { ...store, offers: [] }
        )
      )
    ).toBe('offer')
  })
  it('lets GROS decide text or designed, and writes again only what changed', () => {
    const text = applyHeard(
      noAnswers,
      [],
      { ...quiet, topic: 'new', products: ['Tallow Balm'], format: 'text' },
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
      ...asText({ ...noAnswers, topic: 'update', message: 'Late.' }),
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
    const update: SendAnswers = {
      ...sale,
      topic: 'update',
      message: 'Sorry, orders arrive by Friday, January 8.',
      channel: 'email_design'
    }
    expect(sendSeed(asText(update), products, null)).toMatchObject({
      channel: 'email_text',
      productIds: [],
      // GROS-ASK-003: a code he chose for them stays.
      offerCode: 'WINTER10',
      messageOnly: true
    })
    expect(sendSeed(sale, products, null)).not.toHaveProperty('messageOnly')
  })
  it('never carries an apology into a sale', () => {
    const update: SendAnswers = {
      ...asText({ ...sale, topic: 'update' }),
      title: 'Sorry',
      message: 'Sorry, orders arrive by Friday, January 8.'
    }
    const heard = applyHeard(
      update,
      fullLog([], update),
      { ...quiet, topic: 'sale', products: ['Tallow Balm'], offer: 'none' },
      store,
      '2026-12-29',
      true
    )
    expect(heard.answers).toMatchObject({ topic: 'sale', message: '' })
    expect(heard.answers.title).toBeUndefined()
    expect(nextQuestion(heard.log, heard.answers)).toBe('message')
  })
  it('does not take a question to GROS as an answer', () => {
    const heard = applyHeard(
      { ...noAnswers, topic: 'sale' },
      [{ answer: 'topic' }],
      { ...quiet, products: ['Tallow Balm'] },
      store,
      '2026-12-29',
      false
    )
    expect(heard.answers.productIds).toEqual(['balm'])
    expect(nextQuestion(heard.log, heard.answers)).toBe('products')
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
