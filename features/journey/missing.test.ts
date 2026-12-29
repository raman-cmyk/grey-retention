import { describe, expect, it } from 'vitest'
import { stages, type FlowCard, type SlotKey } from './map'
import { crossSellMissing, missingFlows } from './missing'

const flow = (status: FlowCard['status'], name = 'Flow'): FlowCard => ({
  id: name,
  name,
  status,
  channels: ['email']
})
const journey = (
  have: Partial<Record<SlotKey, FlowCard['status']>>,
  other: FlowCard[] = [],
  complete = true
) => ({
  complete,
  other,
  stages: stages.map((s) => ({
    ...s,
    live: 0,
    slots: s.slots.map((slot) => ({
      ...slot,
      state: slot.signal ? ('arriving' as const) : null,
      beside: [],
      flows: have[slot.key] ? [flow(have[slot.key]!)] : []
    }))
  }))
})
const missing = (...given: Parameters<typeof journey>) => [
  ...missingFlows(journey(...given))
]

describe('missing flows', () => {
  it('names one flow for each job that no live flow does', () => {
    expect(missing({})).toEqual(['welcome', 'checkout', 'again', 'winBack'])
  })
  it('says nothing when a live flow does the job', () => {
    expect(
      missing({ welcome: 'live', cart: 'live', again: 'live', lost: 'live' })
    ).toEqual([])
  })
  it('does not count a flow that is off', () => {
    expect(
      missing({ welcome: 'draft', cart: 'live', again: 'live', lost: 'draft' })
    ).toEqual(['welcome', 'lost'])
  })
  it('counts a live flow that starts another way, by its name', () => {
    expect(missing({}, [flow('live', 'Winback 90')])).not.toContain('winBack')
    expect(missing({}, [flow('draft', 'Winback 90')])).toContain('winBack')
  })
  it('claims nothing while flows are unread, or for one being built', () => {
    expect(missing({}, [], false)).toEqual([])
    expect([
      ...missingFlows(journey({}), new Set<SlotKey>(['checkout']))
    ]).not.toContain('checkout')
  })
  it('asks for a cross-sell flow until a live one is about the products', () => {
    const pair = { bought: 'Day Cream', show: 'Night Oil' }
    const at = (afterOrder: string[], complete = true) =>
      crossSellMissing({ complete, afterOrder }, pair)
    expect(at(['Thank you . Your order is in'])).toBe(true)
    expect(at(['Post purchase . Meet Night Oil'])).toBe(false)
    expect(at(['Cross-sell v2'])).toBe(false)
    expect(at([], false)).toBe(false)
  })
})
