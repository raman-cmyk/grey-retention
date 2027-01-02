import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
const refresh = vi.hoisted(() => vi.fn())
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }))
import type { CampaignCard } from '@/features/campaign-workspace/contracts'
import { campaignPerformance } from './dashboard-model'
import { HomeResults } from './screen'

afterEach(cleanup)
const card = (over: Partial<CampaignCard> = {}): CampaignCard => ({
  id: 'c1',
  title: 'Winter edit',
  channel: 'email_design',
  state: 'sent',
  date: '2027-01-01',
  time: '17:00',
  subject: null,
  html: null,
  text: null,
  href: '/plan/email/c1',
  results: {
    currency: 'USD',
    revenue: 1200,
    orders: 4,
    openRate: 0.5,
    clickRate: 0.02,
    recipients: 1000,
    readAt: null
  },
  ...over
})
const of = (cards: CampaignCard[]) =>
  campaignPerformance(cards, '2026-12-03', '2027-01-02')

describe('the last 30 days on Home', () => {
  it('counts only sent emails of these days, and weighs opens by people', () => {
    const p = of([
      card(),
      card({
        id: 'c2',
        results: {
          ...card().results!,
          revenue: null,
          openRate: 0.2,
          recipients: 3000
        }
      }),
      card({ id: 'old', date: '2026-12-02' }),
      card({ id: 'sms', channel: 'sms' }),
      card({ id: 'next', state: 'scheduled' })
    ])
    expect(p).toMatchObject({
      campaigns: 2,
      revenue: 1200,
      orders: 8,
      recipients: 4000
    })
    expect(p.openRate).toBeCloseTo(0.275)
  })
  it('never says nothing was sent beside a sent campaign without results', () => {
    render(
      <HomeResults
        view={{
          performance: of([
            card({
              subject: '{% if first_name %}{{ first_name }}, {% endif %}hello',
              results: undefined
            })
          ])
        }}
      />
    )
    expect(screen.getByRole('link', { name: 'Hello' })).toHaveAttribute(
      'href',
      '/plan/email/c1'
    )
    expect(screen.getByText('No result yet')).toBeVisible()
    expect(screen.queryByText(/No campaign went out/)).toBeNull()
    expect(screen.queryByText('$0')).toBeNull()
  })
  it('tells an empty month from one that did not load', async () => {
    const { rerender } = render(<HomeResults view={{ performance: of([]) }} />)
    expect(screen.getByText(/No campaign went out/)).toBeVisible()
    rerender(<HomeResults view={{ performance: null }} />)
    expect(screen.queryByText(/No campaign went out/)).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(refresh).toHaveBeenCalled()
  })
})
