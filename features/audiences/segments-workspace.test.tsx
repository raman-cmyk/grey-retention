import {
  fireEvent,
  render,
  screen,
  within,
  cleanup,
  waitFor
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
const mocks = vi.hoisted(() => ({ push: vi.fn(), search: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: mocks.push }) }))
vi.mock('@/features/campaign-workspace/design-search', () => ({
  searchCampaignDesigns: mocks.search
}))
import { SegmentsWorkspace } from './segments-workspace'
import { buildInsights } from './insights'
import { sampleCustomerData } from './insights-sample'

const insights = buildInsights(
  sampleCustomerData(Date.parse('2026-12-09T12:00:00Z'))
)!
function show(sample = false, owner = true) {
  render(
    <SegmentsWorkspace
      insights={insights}
      source="Read from Klaviyo today"
      sample={sample}
      owner={owner}
    />
  )
}
beforeEach(() => {
  mocks.search.mockReset().mockResolvedValue({ items: [], error: null })
  mocks.push.mockReset()
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '')
  }
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open')
  }
})
afterEach(cleanup)

describe('segment campaign workspace', () => {
  it('shows audience evidence only when its rules control is opened', async () => {
    show()
    expect(
      screen.queryByRole('region', { name: 'Rules for Due for a second order' })
    ).toBeNull()
    const toggle = screen.getByRole('button', {
      name: 'View rules for Due for a second order'
    })
    await userEvent.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    expect(
      screen.getByRole('region', { name: 'Rules for Due for a second order' })
    ).toHaveTextContent('Placed Order exactly once')
    await userEvent.click(toggle)
    expect(
      screen.queryByRole('region', { name: 'Rules for Due for a second order' })
    ).toBeNull()
  })
  it('finds real designs for the selected audience and carries it into creation', async () => {
    mocks.search.mockResolvedValue({
      items: [
        {
          id: 'chosen-design',
          subject: 'Your next favourite',
          source: 'Sample studio',
          channel: 'email_text',
          html: null,
          text: 'A personal note'
        }
      ],
      error: null
    })
    show()
    const trigger = screen.getByRole('button', {
      name: 'Find campaign for Due for a second order'
    })
    await userEvent.click(trigger)
    const dialog = screen.getByRole('dialog', { name: 'Find a campaign' })
    expect(within(dialog).getByText(/For Due for a second order/)).toBeVisible()
    await waitFor(() =>
      expect(mocks.search).toHaveBeenCalledWith('bestsellers')
    )
    await userEvent.click(
      await within(dialog).findByRole('button', { name: /Use this design/ })
    )
    expect(mocks.push).toHaveBeenCalledWith(
      '/plan?mode=single&audience=idea%3Adue_second&reference=chosen-design'
    )
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(trigger).toHaveFocus()
  })
  it('shows search failures and supports retry without losing the audience', async () => {
    mocks.search
      .mockRejectedValueOnce(Error('offline'))
      .mockResolvedValue({ items: [], error: null })
    show()
    await userEvent.click(
      screen.getByRole('button', {
        name: 'Find campaign for Due for a second order'
      })
    )
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Could not search'
    )
    await userEvent.click(screen.getByRole('button', { name: /Find designs/ }))
    expect(await screen.findByText(/No matching designs yet/)).toBeVisible()
    fireEvent(
      screen.getByRole('dialog'),
      new Event('cancel', { bubbles: true, cancelable: true })
    )
    expect(screen.queryByRole('dialog')).toBeNull()
  })
  it('separates temporary exclusions from suppression and explains the actual handoff', async () => {
    show()
    await userEvent.click(screen.getByRole('button', { name: 'List cleanup' }))
    expect(
      screen.getByText(
        'Campaign exclusions only. These profiles remain active and billable.'
      )
    ).toBeVisible()
    const recent = screen
      .getByRole('heading', { name: 'Ordered in the last 7 days' })
      .closest('li')!
    expect(
      within(recent).queryByRole('button', { name: 'Review suppression' })
    ).toBeNull()
    await userEvent.click(
      screen.getAllByRole('button', { name: 'Review suppression' })[0]!
    )
    const dialog = screen.getByRole('dialog', { name: 'Review suppression' })
    expect(
      within(dialog).getByText(
        'Final review and confirmation happen in Klaviyo'
      )
    ).toBeVisible()
    expect(
      within(dialog).getByRole('link', { name: /Continue in Klaviyo/ })
    ).toHaveAttribute('href', 'https://www.klaviyo.com/lists')
    expect(within(dialog).getByText(/This is an audience idea/)).toBeVisible()
  })
  it('keeps sample data and staff away from a live suppression handoff', async () => {
    for (const [sample, owner] of [
      [true, true],
      [false, false]
    ] as const) {
      show(sample, owner)
      await userEvent.click(
        screen.getByRole('button', { name: 'List cleanup' })
      )
      await userEvent.click(
        screen.getAllByRole('button', { name: 'Review suppression' })[0]!
      )
      const dialog = screen.getByRole('dialog')
      expect(within(dialog).queryByRole('checkbox')).toBeNull()
      expect(
        within(dialog).queryByRole('link', { name: /Continue in Klaviyo/ })
      ).toBeNull()
      cleanup()
    }
  })
  it('searches saved audiences without silently matching a different segment', async () => {
    show()
    await userEvent.click(
      screen.getByRole('button', { name: 'Saved audiences' })
    )
    const segment = insights.segments!.find((s) => s.active)!
    expect(
      screen.getByRole('link', { name: `Create campaign for ${segment.name}` })
    ).toHaveAttribute(
      'href',
      `/plan?mode=single&audience=segment%3A${segment.id}`
    )
    await userEvent.type(
      screen.getByRole('textbox', { name: 'Search segments' }),
      'does not exist'
    )
    expect(screen.getByText('No matching audiences')).toBeVisible()
    await userEvent.click(screen.getByRole('button', { name: 'Clear search' }))
    expect(screen.getByText(segment.name)).toBeVisible()
  })
})
