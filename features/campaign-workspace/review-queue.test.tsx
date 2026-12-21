import { afterEach, expect, it, vi } from 'vitest'
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within
} from '@testing-library/react'
import type { CampaignCard } from './contracts'
import { CampaignReviewQueue } from './review-queue'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() })
}))

const key = 'campaign-review:test-workspace'
afterEach(() => {
  cleanup()
  localStorage.removeItem(key)
})

const first: CampaignCard = {
  id: 'one',
  title: 'First June email',
  subject: 'First June email',
  channel: 'email_design',
  date: '2027-06-01',
  time: '09:00',
  state: 'scheduled',
  html: null,
  text: null,
  href: '/plan/email/one'
}
const second = {
  ...first,
  id: 'two',
  title: 'Second June email',
  date: '2027-06-02',
  href: '/plan/email/two'
}
const props = {
  cards: [first, second],
  back: '/plan' as const,
  owner: true,
  storageKey: key,
  timezone: 'UTC',
  error: null
}

it('keeps a review on the exact draft after reload and reopens a campaign if its schedule changes', () => {
  const { unmount } = render(<CampaignReviewQueue {...props} />)
  const selected = screen.getByRole('article', { name: 'Selected campaign' })
  expect(
    within(selected).getByRole('heading', { name: first.title })
  ).toBeVisible()
  fireEvent.click(
    within(selected).getByRole('button', { name: 'Looks good · next' })
  )
  expect(
    within(selected).getByRole('heading', { name: second.title })
  ).toBeVisible()
  expect(screen.getByText('1 of 2 checked')).toBeVisible()
  unmount()

  const reopened = render(<CampaignReviewQueue {...props} />)
  expect(screen.getByText('1 of 2 checked')).toBeVisible()
  reopened.rerender(
    <CampaignReviewQueue
      {...props}
      cards={[{ ...first, time: '10:00' }, second]}
    />
  )
  expect(screen.getByText('0 of 2 checked')).toBeVisible()
})
