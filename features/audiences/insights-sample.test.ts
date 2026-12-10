// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { sampleCustomerData } from './insights-sample'
import { buildInsights } from './insights'

const dayMs = 86_400_000
const profiles = Array.from({ length: 1840 }, (_, index) => `sample-${index}`)

function validSample(now: number) {
  const data = sampleCustomerData(now)
  const purchasers = new Set(data.orders.map((order) => order.profile))
  expect(profiles.filter((profile) => !purchasers.has(profile))).toEqual([])
  expect(purchasers.size).toBe(profiles.length)
  expect(
    data.orders.every(
      (order) =>
        Number.isFinite(order.at) &&
        order.at <= now &&
        order.value > 0 &&
        order.items.length > 0
    )
  ).toBe(true)
  const clicks = data.clicks!
  expect(
    clicks.every(
      (click) =>
        click.at <= now &&
        click.at > now - 180 * dayMs &&
        (purchasers.has(click.profile) ||
          /^sample-lead-\d+$/.test(click.profile))
    )
  ).toBe(true)
  expect(new Set(clicks.map((click) => click.profile)).size).toBe(clicks.length)
  expect(
    clicks.filter((click) => click.profile.startsWith('sample-lead-'))
  ).toHaveLength(420)
  return data
}

describe('sample customer history', () => {
  it('builds customer insights from the formerly failing seed', () => {
    const data = validSample(Date.parse('2026-12-10T00:00:00Z'))
    expect(buildInsights(data)).not.toBeNull()
  })

  it.each([
    '2026-12-09T23:59:59.999Z',
    '2026-12-10T00:00:00.000Z',
    '2026-12-10T23:59:59.999Z',
    '2026-12-11T00:00:00.000Z'
  ])('retains every purchaser across the seed-day boundary at %s', (at) => {
    validSample(Date.parse(at))
  })

  it('keeps valid histories and coherent clicks across every December daily seed', () => {
    const start = Date.parse('2026-12-01T12:00:00Z')
    for (let day = 0; day < 31; day++) validSample(start + day * dayMs)
  })

  it('produces the same history for the same seeded instant', () => {
    const now = Date.parse('2026-12-10T12:00:00Z')
    expect(sampleCustomerData(now)).toEqual(sampleCustomerData(now))
  })
})
