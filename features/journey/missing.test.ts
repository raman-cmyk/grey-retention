import { describe, expect, it } from 'vitest'
import type { FlowCard } from './map'
import { crossSellMissing, maybeHave } from './missing'

const flow = (status: FlowCard['status'], name = 'Flow'): FlowCard => ({
  id: name,
  name,
  status,
  channels: ['email']
})
describe('missing flows', () => {
  it('says when a live flow that starts another way may do the job', () => {
    expect(maybeHave('winBack', [flow('live', 'Winback 90')])).toBe(
      'Your flow “Winback 90” may already do this'
    )
    expect(maybeHave('winBack', [flow('draft', 'Winback 90')])).toBeNull()
    expect(maybeHave('cart', [flow('live', 'Winback 90')])).toBeNull()
    expect(maybeHave('second', [flow('live', 'VIP')])).toBe(
      'You may already have this one'
    )
    expect(maybeHave('second', [])).toBeNull()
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
