import { render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import CampaignPage from '@/app/(gros)/results/campaigns/[campaignId]/page'

const mocks = vi.hoisted(() => ({
  requestContext: vi.fn(),
  campaignDetail: vi.fn(),
  campaignPageData: vi.fn()
}))

vi.mock('@/features/campaign-workspace/plan-approval-actions', () => ({
  approvePlan: vi.fn()
}))
vi.mock('@/features/auth/application/request-context', () => ({
  requireRequestContext: mocks.requestContext
}))
vi.mock('@/features/klaviyo-detail/detail', () => ({
  campaignDetail: mocks.campaignDetail
}))
vi.mock('@/features/klaviyo-detail/detail-screen', () => ({
  CampaignScreen: () => <h1>Klaviyo campaign</h1>
}))
vi.mock('./move-actions', () => ({
  moveCampaignAction: vi.fn(),
  campaignMoveStatus: vi.fn()
}))
vi.mock('./data', () => ({ campaignPageData: mocks.campaignPageData }))
vi.mock('@/components/gros/nav', () => ({
  AppPage: ({
    children,
    title
  }: {
    children: React.ReactNode
    title: string
  }) => (
    <main>
      <h1>{title}</h1>
      {children}
    </main>
  )
}))

it('opens synced results when the legacy detail source has no live campaign', async () => {
  const workspace = { tenantId: 'current-workspace' }
  mocks.requestContext.mockResolvedValue(workspace)
  mocks.campaignDetail.mockResolvedValue({ state: 'not_found' })
  mocks.campaignPageData.mockResolvedValue({
    month: '2026-12',
    cards: [
      {
        title: 'Winter launch',
        klaviyoCampaignId: 'live-campaign',
        state: 'sent',
        channel: 'email_text',
        date: '2026-11-29',
        subject: 'Your winter launch',
        text: 'The saved campaign.',
        results: { orders: 17, revenue: 1200, currency: 'USD' }
      }
    ]
  })

  render(
    await CampaignPage({
      params: Promise.resolve({ campaignId: 'live-campaign' })
    })
  )

  expect(mocks.campaignPageData).toHaveBeenCalledWith(workspace, undefined)
  expect(screen.getByRole('heading', { name: 'Winter launch' })).toBeVisible()
  expect(screen.getByText('$1,200.00')).toBeVisible()
  expect(screen.getByText('The saved campaign.')).toBeVisible()
  expect(screen.queryByRole('link', { name: 'View full results' })).toBeNull()
  expect(
    screen.getByRole('link', { name: 'Back to calendar' })
  ).toHaveAttribute('href', '/plan?month=2026-11')
})
