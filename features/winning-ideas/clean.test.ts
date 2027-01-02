import { describe, expect, it } from 'vitest'
import { codesIn, leftOver, needsOf, type CleanFacts } from './clean'

const facts = (more: Partial<CleanFacts> = {}): CleanFacts => ({
  events: ['Valentine’s Day'],
  codes: ['SANTA', 'WELCOME'],
  gone: ['Pumpkin Balm - 50 ml'],
  month: '2027-02',
  timezone: 'America/New_York',
  ...more
})

describe('what may not come along from an old email', () => {
  it.each([
    ['Find the hidden code SANTA in the email', 'a discount code'],
    ['A hunt for GLOW25', 'a discount code'],
    ['Save 20% on gifts', 'a price or a percent'],
    ['Gifts under $50', 'a price or a percent'],
    ['Order before Nov 28', 'a date'],
    ['Our best of 2026', 'a date'],
    ['A Black Friday gift finder', 'the occasion “black friday”'],
    ['One last Cyber Monday reminder', 'the occasion “cyber monday”'],
    ['Santa hid something for you', 'the occasion “santa”'],
    ['A holiday gift guide', 'the occasion “holiday”'],
    ['A summer routine', 'the season “summer”'],
    [
      'Bring Pumpkin Balm back',
      'the product “Pumpkin Balm - 50 ml”, which is not for sale'
    ]
  ])('finds it: %s', (text, problem) => {
    expect(leftOver(text, facts())).toBe(problem)
  })
  it.each([
    'Valentine’s offer hunt',
    'A gift for someone special',
    'A winter routine in three steps',
    'You are welcome to reply'
  ])('leaves a new idea alone: %s', (text) => {
    expect(leftOver(text, facts())).toBeNull()
  })
  it('lets Christmas words in only when the month has Christmas', () => {
    const december = facts({ events: ['Christmas Day'], month: '2027-12' })
    expect(leftOver('Santa’s holiday gift guide', december)).toBeNull()
    expect(leftOver('Santa’s gift guide', facts({ events: [] }))).toBeTruthy()
  })
  it('knows that February is summer in Australia', () => {
    const south = facts({ timezone: 'Australia/Sydney' })
    expect(leftOver('A summer routine', south)).toBeNull()
    expect(leftOver('A winter routine', south)).toBeTruthy()
  })
  it('reads the codes an email names, never plain words', () => {
    expect(
      codesIn(
        'Use code: SANTA today. Enter the code “ICE-10”. The code is on us'
      )
    ).toEqual(['SANTA', 'ICE-10'])
  })
  it('marks an offer or a deadline the AI did not mention', () => {
    expect(needsOf('Valentine’s offer hunt', 'nothing')).toBe('offer')
    expect(needsOf('Last chance reminder', 'offer')).toBe('deadline')
    expect(needsOf('A gift with a feeling', 'nothing')).toBe('nothing')
  })
})
