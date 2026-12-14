import { describe, expect, it } from 'vitest'
import { billSaving, emailTiers, tierFor } from './klaviyo-plan'

describe('Klaviyo Email plan maths (AUD-HOME-002)', () => {
  it('keeps the price ladder sorted, with ten sends per profile', () => {
    for (let i = 1; i < emailTiers.length; i++) {
      expect(emailTiers[i]!.profiles).toBeGreaterThan(
        emailTiers[i - 1]!.profiles
      )
      expect(emailTiers[i]!.usd).toBeGreaterThan(emailTiers[i - 1]!.usd)
    }
    expect(tierFor(5_000, 50_000)).toEqual({ profiles: 5_000, usd: 100 })
    // Too many sends for the 5,000 tier: the next one that covers them.
    expect(tierFor(5_000, 52_000)).toEqual({ profiles: 5_500, usd: 110 })
    expect(tierFor(200, 400)).toEqual({ profiles: 250, usd: 0 })
    expect(tierFor(200, 900)).toEqual({ profiles: 500, usd: 20 })
    expect(tierFor(150_001, 0)).toBeNull()
  })

  it('prices the drop from the current plan to the cheapest one that fits', () => {
    expect(
      billSaving({
        active: 24_100,
        planProfiles: 25_000,
        monthlySends: 120_000,
        suppressible: 12_000,
        priceable: true
      })
    ).toEqual({
      kind: 'saves',
      from: { profiles: 25_000, usd: 400 },
      to: { profiles: 12_500, usd: 275 },
      usdPerMonth: 125,
      people: 12_000
    })
  })

  it('saves nothing when the plan stays the same, and never guesses a custom plan', () => {
    expect(
      billSaving({
        active: 9_000,
        planProfiles: 10_000,
        monthlySends: 30_000,
        suppressible: 50,
        priceable: true
      })
    ).toEqual({ kind: 'same_tier', people: 50 })
    expect(
      billSaving({
        active: 180_000,
        planProfiles: 200_000,
        monthlySends: null,
        suppressible: 90_000,
        priceable: true
      })
    ).toEqual({ kind: 'unpriced', people: 90_000 })
    expect(
      billSaving({
        active: 9_000,
        planProfiles: null,
        monthlySends: null,
        suppressible: 5_000,
        priceable: true
      })
    ).toEqual({ kind: 'unpriced', people: 5_000 })
  })

  it('credits suppression only with what it saves, never an oversized plan', () => {
    // Today's 5,400 already fit the 5,500 tier: 100 fewer saves nothing.
    expect(
      billSaving({
        active: 5_400,
        planProfiles: 10_000,
        monthlySends: 20_000,
        suppressible: 100,
        priceable: true
      })
    ).toEqual({ kind: 'same_tier', people: 100 })
    // 2,000 fewer moves 5,500 ($110) to 3,500 ($80): $30, not $70.
    expect(
      billSaving({
        active: 5_400,
        planProfiles: 10_000,
        monthlySends: 20_000,
        suppressible: 2_000,
        priceable: true
      })
    ).toMatchObject({
      kind: 'saves',
      from: { profiles: 5_500 },
      to: { profiles: 3_500 },
      usdPerMonth: 30
    })
  })

  it('never prices another currency, an SMS plan or unknown sends', () => {
    const facts = {
      active: 8_240,
      planProfiles: 10_000,
      monthlySends: 41_000,
      suppressible: 3_120
    }
    expect(billSaving({ ...facts, priceable: false })).toEqual({
      kind: 'unpriced',
      people: 3_120
    })
    expect(
      billSaving({ ...facts, monthlySends: null, priceable: true })
    ).toEqual({ kind: 'unpriced', people: 3_120 })
  })

  it('waits while Klaviyo counts, and caps the segment at the billed profiles', () => {
    expect(
      billSaving({
        active: 1,
        planProfiles: 500,
        monthlySends: 0,
        suppressible: null,
        priceable: true
      })
    ).toEqual({ kind: 'counting' })
    expect(
      billSaving({
        active: 0,
        planProfiles: 500,
        monthlySends: 0,
        suppressible: 10,
        priceable: true
      })
    ).toEqual({ kind: 'nobody' })
    expect(
      billSaving({
        active: 900,
        planProfiles: 1_000,
        monthlySends: 0,
        suppressible: 5_000,
        priceable: true
      })
    ).toMatchObject({ kind: 'saves', people: 900, usdPerMonth: 30 })
  })
})
