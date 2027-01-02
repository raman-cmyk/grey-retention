import { describe, expect, it } from 'vitest'
import {
  adjacentMonth,
  campaignUiSchema,
  maxPlanCampaigns,
  monthDays,
  monthValue
} from './contracts'
import { finalAnswer } from '@/features/gros/agent'
import { emptyCheckpoint } from '@/features/gros/agent-contract'
import { readAnswer } from '@/features/gros/answer'

describe('Campaigns dates and durable plan cards', () => {
  it('uses whole Monday-first weeks without host timezone shifts, including leap years', () => {
    const days = monthDays('2028-02')
    expect(days[0]?.date).toBe('2028-01-31')
    expect(days.filter((d) => d.current)).toHaveLength(29)
    expect(days.length % 7).toBe(0)
    expect(new Set(days.map((d) => d.date)).size).toBe(days.length)
    expect(adjacentMonth('2026-12', 1)).toBe('2027-01')
    expect(adjacentMonth('2027-01', -1)).toBe('2026-12')
  })
  it.each([
    '2026-13',
    '2026-00',
    '2026-1',
    null,
    ['2026-12'],
    'https://example.com'
  ])('rejects malformed calendar input %j', (value) => {
    expect(monthValue(value, '2026-12-08')).toBe('2026-12')
  })
  it('does not accept arbitrary controls, invalid dates or invented URL references', () => {
    expect(
      campaignUiSchema.safeParse({ type: 'html', html: '<script />' }).success
    ).toBe(false)
    expect(
      campaignUiSchema.safeParse({
        type: 'plan',
        title: 'Plan',
        campaigns: [
          {
            date: '2026-02-30',
            title: 'Launch',
            channel: 'sms',
            goal: 'Announce',
            reference: 'https://example.com'
          }
        ]
      }).success
    ).toBe(false)
  })
  it('retains every plan row under the stored message limit, even with maximum field sizes', () => {
    const ui = {
      type: 'plan' as const,
      title: 'T'.repeat(120),
      campaigns: Array.from({ length: maxPlanCampaigns }, (_, i) => ({
        date: `2026-12-${String(i + 10).padStart(2, '0')}`,
        title: '"'.repeat(80),
        channel: 'email_design' as const,
        goal: '"'.repeat(180),
        reference: '00000000-0000-4000-8000-000000000001'
      }))
    }
    const result = finalAnswer(
      {
        message: '"'.repeat(5000),
        followUps: [],
        tools: [],
        draft: null,
        campaignUi: ui
      },
      emptyCheckpoint()
    )
    const body = JSON.stringify(result)
    expect(body.length).toBeLessThanOrEqual(7900)
    const saved = readAnswer(body)?.campaignUi
    expect(saved?.type).toBe('plan')
    if (saved?.type === 'plan') {
      expect(saved.campaigns).toHaveLength(maxPlanCampaigns)
      expect(
        saved.campaigns.map(({ date, title, reference }) => ({
          date,
          title,
          reference
        }))
      ).toEqual(
        ui.campaigns.map(({ date, title, reference }) => ({
          date,
          title,
          reference
        }))
      )
    }
  })
})
