import { describe, expect, it } from 'vitest'
import { setupFixture } from '@/tests/fixtures/campaign-setup'
import { referenceBrief } from './setup-defaults'
import type { HeardEmail } from './contracts'
import {
  answersFrom,
  applyHeard,
  fullLog,
  isSendChat,
  nextQuestion,
  noAnswers,
  sendContext,
  typedMessage,
  sendSeed,
  usableAnswers,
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
const all = fullLog([])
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
  it('fills in what GROS heard, and he still confirms it', () => {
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
      'topic'
    )
    expect(heard.answers).toMatchObject({
      topic: 'sale',
      productIds: ['balm'],
      offer: undefined,
      audience: 'Engaged90',
      date: null
    })
    expect(nextQuestion(heard.log, heard.answers)).toBe('products')
  })
  it('takes his typed answer to the question on screen, and asks again what he changes', () => {
    const typed = applyHeard(
      sale,
      [{ answer: 'topic' }, { answer: 'products' }],
      { ...quiet, offer: 'none' },
      store,
      '2026-12-29',
      'offer'
    )
    expect(typed.answers.offer).toBeNull()
    expect(nextQuestion(typed.log, typed.answers)).toBe('message')
    const later = applyHeard(
      sale,
      all,
      { ...quiet, offer: 'none', message: 'Lower prices' },
      store,
      '2026-12-29'
    )
    expect(later.changed).toEqual(['offer', 'message'])
    expect(nextQuestion(later.log, later.answers)).toBe('offer')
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
