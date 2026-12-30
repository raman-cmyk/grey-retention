import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { CampaignChatUi } from './chat-ui'
import { OlderIdeasContext } from './plan-approve'

const mocks = vi.hoisted(() => ({ approve: vi.fn(), refresh: vi.fn() }))
vi.mock('./plan-approval-actions', () => ({ approvePlan: mocks.approve }))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: mocks.refresh })
}))
const ui = {
  type: 'plan' as const,
  title: 'February',
  campaigns: [
    {
      title: 'Balm',
      date: '2027-02-04',
      channel: 'email_design' as const,
      goal: 'Sell the balm',
      reference: null
    }
  ]
}
beforeEach(() => vi.clearAllMocks())
afterEach(cleanup)

it('puts the plan he sees on the calendar, after an error too', async () => {
  mocks.approve
    .mockResolvedValueOnce({ error: 'Try again.' })
    .mockResolvedValueOnce({ approved: true })
  render(
    <OlderIdeasContext.Provider value={new Set(['2027-02'])}>
      <CampaignChatUi ui={ui} reply={vi.fn()} chat="chat" />
    </OlderIdeasContext.Provider>
  )
  expect(screen.getByText(/replaces the older ideas/)).toBeVisible()
  const button = screen.getByRole('button', { name: 'Approve plan' })
  fireEvent.click(button)
  expect(await screen.findByRole('alert')).toHaveTextContent('Try again.')
  fireEvent.click(button)
  expect(await screen.findByText('Approved')).toBeVisible()
  const [first, second] = mocks.approve.mock.calls.map(([input]) => input)
  expect(first).toMatchObject({
    chat: 'chat',
    replaces: true,
    plan: { title: 'February', campaigns: ui.campaigns }
  })
  expect(second.request).toBe(first.request)
  expect(mocks.refresh).toHaveBeenCalledOnce()
})
it('offers no approval to a member or for an approved plan', () => {
  const { rerender } = render(<CampaignChatUi ui={ui} reply={vi.fn()} />)
  expect(screen.queryByRole('button', { name: 'Approve plan' })).toBeNull()
  rerender(<CampaignChatUi ui={ui} reply={vi.fn()} chat="chat" approved />)
  expect(screen.queryByRole('button', { name: 'Approve plan' })).toBeNull()
  expect(screen.getByText('Approved')).toBeVisible()
})
