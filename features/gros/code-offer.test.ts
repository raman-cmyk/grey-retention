import { describe, expect, it } from 'vitest'
import { codeOffer, codeOfferLabel } from './code-offer'

const offer = (heard: Parameters<typeof codeOffer>[0], ...messages: string[]) =>
  codeOffer(heard, { messages, today: '2026-12-29' })
const spring = { code: 'SPRING15', percent: 15, expires: '2027-01-10' }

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
