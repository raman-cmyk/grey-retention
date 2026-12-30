import { describe, expect, it } from 'vitest'
import { codeOffer, codeOfferLabel } from './code-offer'

const offer = (heard: Parameters<typeof codeOffer>[0], ...messages: string[]) =>
  codeOffer(heard, { messages, today: '2026-12-29' })
const spring = { code: 'SPRING15', percent: 15, expires: '2027-01-10' }

describe('a new code he asks for (OFFER-CODES-001)', () => {
  const make = (
    heard: Partial<typeof spring>,
    message: string,
    canMake = true
  ) =>
    codeOffer(
      { ...spring, ...heard, make: true },
      { messages: [message], today: '2026-12-29', canMake }
    )
  it('may carry a name GROS proposes, but only the percent he wrote', () => {
    const found = make({}, 'make me a code for 15% off')
    expect(found).toEqual({ ...spring, make: true })
    expect(codeOfferLabel(found!)).toBe(
      'Make SPRING15 in Shopify: 15% off, until 10 Jan 2027, once per customer'
    )
    expect(make({ percent: 20 }, 'make me a code for 15% off')).toBeNull()
    expect(make({}, 'make me a code')).toBeNull()
  })
  it('is offered only when his store lets GROS make codes', () => {
    expect(make({}, 'make me a code for 15% off', false)).toBeNull()
  })
})
describe('a discount code named in the chat (GROS-SMART-002)', () => {
  it('offers the code, percent and last day he named', () => {
    const found = offer(spring, 'New code SPRING15, 15% off until 10 January')
    expect(found).toEqual(spring)
    expect(codeOfferLabel(found!)).toBe(
      'Save SPRING15: 15% off, until 10 Jan 2027'
    )
    expect(codeOfferLabel({ ...spring, expires: null })).toBe(
      'Save SPRING15: 15% off, no end date'
    )
  })
  it('joins what he said over several messages, in his own spelling', () => {
    expect(
      offer(
        { ...spring, code: 'spring15', expires: null },
        'I made a code, Spring15',
        'it gives 15 percent'
      )
    ).toEqual({ code: 'Spring15', percent: 15, expires: null })
  })
  it('reads a percent the way people type it', () => {
    for (const said of ['SPRING15 -15%', 'SPRING15 = 15 % off', '15% SPRING15'])
      expect(offer(spring, said)).toEqual(spring)
  })
  it('takes a number for a percent only when he wrote it as one', () => {
    const open = { ...spring, expires: null }
    for (const said of [
      ['I made code SPRING15, it works until 15 January'],
      ['new code SPRING15, $15 off'],
      ['SPRING15 gives 15 euro off'],
      ['SPRING15, 15 percentile'],
      ['show me my last 15 emails', 'Use SPRING15'],
      ['fifteen percent off with SPRING15']
    ])
      expect(offer(open, ...said)).toBeNull()
    expect(
      offer({ code: 'VIP', percent: 20, expires: null }, 'I have 20 VIP people')
    ).toBeNull()
    for (const said of [
      'SPRING15 15pct',
      'SPRING15: %15 off',
      'SPRING15 mit 15 Prozent',
      'SPRING15 15 por ciento',
      'SPRING15 скидка 15 процентов',
      'SPRING15 gives 15%.'
    ])
      expect(offer(open, said)).toEqual(open)
  })
  it('joins a code and a percent only when he said them together', () => {
    const open = { ...spring, expires: null }
    expect(
      offer(
        open,
        'My open rate is 15%',
        'Is that good?',
        'Use SPRING15 in the next email'
      )
    ).toBeNull()
    expect(offer(open, 'a 15% code', 'SPRING15')).toEqual(open)
  })
  it('keeps the spelling he gave the code, not a word like it', () => {
    const summer = { code: 'SUMMER', percent: 20, expires: null }
    const made = 'I made code SUMMER, 20% off'
    for (const heard of [summer, { ...summer, code: 'summer' }])
      expect(offer(heard, made, 'put it in the summer email please')).toEqual(
        summer
      )
    expect(offer(summer, 'SUMMER for the summer sale, 20%')).toEqual(summer)
    // Two spellings and the model names neither: ask, never guess.
    expect(
      offer({ ...summer, code: 'Summer' }, 'SUMMER for the summer sale, 20%')
    ).toBeNull()
  })
  it('never offers a code or a percent he did not write', () => {
    expect(offer({ ...spring, code: 'VIP-15' }, 'Use VIP-15')).toBeNull()
    expect(offer(spring, 'Make me a spring code with 15% off')).toBeNull()
    expect(offer(spring, 'Use SPRING15')).toBeNull()
    expect(offer(spring, 'Use SPRING15-VIP, 15% off')).toBeNull()
    expect(offer(spring, 'SPRING15 takes 1.15% or 150% off')).toBeNull()
    expect(offer({ ...spring, percent: 20 }, 'SPRING15, 15% off')).toBeNull()
  })
  it('drops what the store could not save', () => {
    const said = 'SPRING15 A! 15% off, 12.5% off, 0% off, 101% off'
    expect(offer({ ...spring, code: 'A!' }, said)).toBeNull()
    for (const percent of [12.5, 0, 101, Number.NaN])
      expect(offer({ ...spring, percent }, said)).toBeNull()
    for (const expires of ['2026-12-28', '10 January', '2027-02-30', ''])
      expect(offer({ ...spring, expires }, said)).toBeNull()
    // The last day itself still counts.
    expect(offer({ ...spring, expires: '2026-12-29' }, said)).not.toBeNull()
    expect(offer(null, said)).toBeNull()
    expect(offer(undefined, said)).toBeNull()
  })
})
