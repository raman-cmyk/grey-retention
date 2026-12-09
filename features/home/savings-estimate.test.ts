import { describe, expect, it } from 'vitest'
import { estimateSavings } from './savings-estimate'

const scenario = {
  active: '8000',
  suppress: '3000',
  currentPrice: '175.75',
  lowerPrice: '100.50',
  profileLimit: '5000',
  monthlySends: '50000',
  sendLimit: '50000',
  currency: 'USD'
}

describe('Klaviyo savings estimate', () => {
  it('accepts exact profile and send limits and calculates in cents', () => {
    expect(estimateSavings(scenario)).toEqual({
      kind: 'fits',
      remaining: 5000,
      savingMinor: 7525,
      currency: 'USD'
    })
  })

  it('shows both shortfalls without quoting savings when a plan is too small', () => {
    expect(
      estimateSavings({ ...scenario, suppress: '2500', sendLimit: '40000' })
    ).toEqual({
      kind: 'does_not_fit',
      remaining: 5500,
      profilesOver: 500,
      sendsOver: 10000
    })
  })

  it.each([
    { suppress: '8001' },
    { active: '-2' },
    { lowerPrice: '' },
    { currentPrice: '100.005' },
    { currency: 'XXX' }
  ])('rejects an invalid scenario (%j)', (input) => {
    expect(estimateSavings({ ...scenario, ...input }).kind).toBe('invalid')
  })

  it('supports a free target tier and avoids negative savings', () => {
    expect(estimateSavings({ ...scenario, lowerPrice: '0' })).toMatchObject({
      savingMinor: 17575
    })
    expect(estimateSavings({ ...scenario, lowerPrice: '200' })).toMatchObject({
      savingMinor: 0
    })
  })
})
