import { describe, expect, it } from 'vitest'
import type { CodeNow } from '@/lib/providers/shopify/reads'
import {
  codeName,
  heardOffer,
  judgeOffer,
  type OfferFacts
} from './month-offer'

const said = (more: object = {}) => ({
  label: '20% off everything',
  kind: 'percent',
  percent: 20,
  code: null,
  first_day: null,
  last_day: null,
  problem: null,
  ...more
})
const heard = (words: string, more: object = {}) => {
  const read = heardOffer(said(more), words)
  if (!('heard' in read) || !read.heard) throw new Error(read.error)
  return read.heard
}
const facts: OfferFacts = {
  words: '20% off',
  most: 25,
  codes: [],
  canMake: true,
  from: '2027-01-01',
  to: '2027-01-31',
  timezone: 'UTC'
}
const store = (more: Partial<CodeNow> = {}): CodeNow => ({
  state: 'active',
  percent: 20,
  startsAt: null,
  endsAt: null,
  ...more
})

describe('CAMP-MONTH-001: an offer in plain words', () => {
  it('never takes a percent or a code he did not say', () => {
    expect(heardOffer(said(), 'a nice sale')).toHaveProperty('error')
    expect(heardOffer(said(), '120% off')).toHaveProperty('error')
    expect(heard('20% off', { code: 'INVENTED' }).code).toBeNull()
    expect(heard('20% off with jan20', { code: 'JAN20' }).code).toBe('jan20')
    expect(heard('half price', { percent: 50 }).percent).toBe(50)
  })
  it('says why GROS could not read it', () => {
    expect(heardOffer({ nonsense: true }, 'x')).toHaveProperty('error')
    expect(heardOffer(said({ problem: 'What do they get?' }), 'hm')).toEqual({
      error: 'What do they get?'
    })
    expect(
      heardOffer(
        said({ first_day: '2027-01-09', last_day: '2027-01-02' }),
        '20% off'
      )
    ).toHaveProperty('error')
  })
  it('works only when the store says so', () => {
    const offer = heard('20% off with JAN20', { code: 'JAN20' })
    expect(judgeOffer(offer, store(), facts).state).toBe('works')
    expect(judgeOffer(offer, 'none', facts)).toMatchObject({
      state: 'untested',
      fix: 'connect'
    })
    expect(judgeOffer(offer, 'failed', facts).state).toBe('untested')
    for (const answer of [
      store({ percent: 10 }),
      store({ state: 'other' }),
      store({ state: 'ended' }),
      store({ endsAt: '2026-12-20T00:00:00Z' }),
      store({ startsAt: '2027-02-10T00:00:00Z' })
    ])
      expect(judgeOffer(offer, answer, facts).state).toBe('blocked')
    expect(judgeOffer(offer, store({ state: 'missing' }), facts)).toMatchObject(
      { state: 'blocked', fix: 'make', newCode: 'JAN20' }
    )
  })
  it('keeps to his limits and to the days that are planned', () => {
    const offer = heard('20% off')
    expect(judgeOffer(offer, 'none', { ...facts, most: 15 })).toMatchObject({
      state: 'blocked',
      fix: 'limits'
    })
    expect(judgeOffer(offer, 'none', { ...facts, most: null }).state).toBe(
      'blocked'
    )
    expect(
      judgeOffer(heard('20% off', { last_day: '2026-12-31' }), 'none', facts)
        .state
    ).toBe('blocked')
  })
  it('offers a free name for a code that does not exist yet', () => {
    expect(judgeOffer(heard('20% off'), 'none', facts)).toMatchObject({
      state: 'untested',
      newCode: 'JAN20'
    })
    expect(codeName('2027-01-01', 20, [{ code: 'jan20' }])).toBe('JAN20B')
  })
})
