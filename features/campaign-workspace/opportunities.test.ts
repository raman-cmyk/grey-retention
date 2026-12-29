// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { campaignOpportunities } from './opportunities'
import { buildInsights } from '@/features/audiences/insights'
import { sampleCustomerData } from '@/features/audiences/insights-sample'
const now = Date.parse('2026-12-15T00:00:00Z')
const insights = buildInsights(sampleCustomerData(now))!
describe('customer opportunities are evidence, not promised money', () => {
  it('never treats demo or disconnected data as a live opportunity', () => {
    expect(
      campaignOpportunities(
        { state: 'ready', sample: true, insights, refreshing: false },
        now
      ).opportunities
    ).toEqual([])
    expect(
      campaignOpportunities({ state: 'not_connected' }, now).opportunities
    ).toEqual([])
  })
  it('keeps historical value separate and preserves the exact audience intent', () => {
    const data = campaignOpportunities(
      { state: 'ready', sample: false, insights, refreshing: false },
      now
    )
    expect(data.opportunities.length).toBeGreaterThan(0)
    expect(data).not.toHaveProperty('totalRevenue')
    for (const idea of data.opportunities) {
      expect(idea.href).toContain(encodeURIComponent(`idea:${idea.key}`))
      expect(idea.send).toBeTruthy()
    }
  })
  it('asks for a new read when the numbers are over a day old', () => {
    const view = {
      state: 'ready' as const,
      sample: false,
      refreshing: false,
      insights
    }
    expect(campaignOpportunities(view, now).stale).toBe(false)
    expect(campaignOpportunities(view, now + 2 * 86400000).stale).toBe(true)
  })
  it('says a partial read plainly and still lets the owner act on it', () => {
    const data = campaignOpportunities(
      {
        state: 'ready',
        sample: false,
        refreshing: false,
        insights: {
          ...insights,
          window: { ...insights.window, complete: false }
        }
      },
      now
    )
    expect(data.source?.complete).toBe(false)
    expect(data).toMatchObject({ stale: false, problem: null })
    expect(data.opportunities.length).toBeGreaterThan(0)
  })
  it('keeps the reason when Klaviyo could not be read', () => {
    expect(
      campaignOpportunities(
        { state: 'unavailable', reason: 'Klaviyo is slow.', retry: true },
        now
      )
    ).toMatchObject({ problem: 'Klaviyo is slow.', retry: true })
    expect(campaignOpportunities({ state: 'reading' }, now)).toMatchObject({
      state: 'reading',
      refreshing: true
    })
  })
})
