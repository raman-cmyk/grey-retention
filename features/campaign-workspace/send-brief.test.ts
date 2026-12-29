import { describe, expect, it } from 'vitest'
import { setupFixture } from '@/tests/fixtures/campaign-setup'
import { referenceBrief } from './setup-defaults'
import {
  answersFrom,
  noAnswers,
  sendMissing,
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
describe('the brief of one email', () => {
  it('does not take "A sale" as a brief', () => {
    expect(sendMissing(noAnswers)).toEqual(['what it is for'])
    expect(
      sendMissing({ ...noAnswers, topic: 'sale', date: '2027-01-05' })
    ).toEqual(['products', 'offer', 'who gets it'])
    expect(sendMissing(sale)).toEqual([])
  })
  it('asks what the deal is when a sale has no code', () => {
    expect(sendMissing({ ...sale, offer: null })).toEqual(['message'])
    expect(
      sendMissing({ ...sale, offer: null, message: 'Lower prices all week' })
    ).toEqual([])
    expect(sendMissing({ ...sale, topic: 'new', offer: null })).toEqual([])
  })
  it('asks again for an answer the store can no longer offer', () => {
    const now = usableAnswers(sale, { products: [], audiences: [], offers: [] })
    expect(sendMissing(now)).toEqual(['products', 'offer', 'who gets it'])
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
