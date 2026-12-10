// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { sampleCustomerData } from './insights-sample'
import { buildInsights } from './insights'

describe('sample customer history', () => {
  it('retains the first purchase when its possible repeat would be in the future', () => {
    // This daily seed previously removed the first profile's valid purchase
    // and then tried to read its last order from an empty list.
    const now = Date.parse('2026-12-10T00:00:00Z')
    const data = sampleCustomerData(now)
    expect(data.orders.some((order) => order.profile === 'sample-0')).toBe(true)
    expect(data.orders.every((order) => order.at <= now)).toBe(true)
    expect(buildInsights(data)).not.toBeNull()
  })

  it('keeps every synthetic customer first purchase across changing daily seeds', () => {
    const start = Date.parse('2026-12-01T00:00:00Z')
    for (let day = 0; day < 31; day++) {
      const now = start + day * 86_400_000
      const data = sampleCustomerData(now)
      expect(new Set(data.orders.map((order) => order.profile)).size).toBe(1840)
      expect(data.orders.every((order) => order.at <= now)).toBe(true)
    }
  })
})
