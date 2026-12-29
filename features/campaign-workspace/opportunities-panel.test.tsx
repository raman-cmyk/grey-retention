import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within
} from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CampaignOpportunitiesPanel } from './opportunities-panel'
import type { CampaignOpportunities } from './opportunities'

const ready: CampaignOpportunities = {
  state: 'ready',
  readAt: '2026-12-29T06:00:00Z',
  source: { orders: 4000, from: '2026-03-03', complete: false },
  stale: false,
  problem: null,
  retry: false,
  refreshing: false,
  opportunities: [
    {
      key: 'due_second',
      name: 'Due for a second order',
      rule: 'Placed Order exactly once',
      people: 156,
      why: 'Right in that window.',
      send: 'Try a bestseller',
      href: '/plan?mode=single&audience=idea%3Adue_second',
      money: 'About $900 if 45% come back'
    },
    {
      key: 'full_price',
      name: 'Full-price fans',
      rule: 'Never with a discount code',
      people: 1296,
      why: 'You keep the margin.',
      send: 'Share new arrivals',
      href: '/plan?mode=single&audience=idea%3Afull_price',
      money: null
    }
  ]
}
const call = vi.fn()
const answer = (body: Partial<CampaignOpportunities>, ok = true) =>
  call.mockResolvedValueOnce({
    ok,
    json: async () => ({ ...ready, ...body })
  })
const sent = () =>
  call.mock.calls.map((c) => JSON.parse((c[1] as { body: string }).body))
const show = async (owner = true) => {
  render(
    <CampaignOpportunitiesPanel
      owner={owner}
      calendarHref="/plan?month=2026-12"
    />
  )
  await act(async () => vi.advanceTimersByTimeAsync(0))
}
beforeEach(() => {
  vi.useFakeTimers()
  call.mockReset()
  vi.stubGlobal('fetch', call)
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('who to email next', () => {
  it('shows the saved groups with the page, and one group at a time', async () => {
    answer({})
    await show()
    expect(sent()).toEqual([{ refresh: false }])
    const detail = screen.getByRole('region', {
      name: 'Due for a second order'
    })
    expect(detail).toHaveTextContent('156 people')
    expect(
      within(detail).getByRole('link', { name: 'Create email' })
    ).toHaveAttribute(
      'href',
      '/plan?month=2026-12&mode=single&audience=idea%3Adue_second'
    )
    // A partial read is one plain line, and never blocks the email.
    expect(
      screen.getByText(/From your newest 4,000 orders since Mar 3, 2026/)
    ).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Full-price fans/ }))
    expect(
      screen.getByRole('region', { name: 'Full-price fans' })
    ).toHaveTextContent('1,296 people')
  })

  it('updates old numbers by itself and then opens the email', async () => {
    answer({ stale: true })
    answer({ stale: true, refreshing: true })
    answer({})
    await show()
    expect(sent()).toEqual([{ refresh: false }, { refresh: true }])
    expect(screen.getByText('Updating your numbers…')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Create email' })).toBeNull()
    await act(async () => vi.advanceTimersByTimeAsync(5000))
    expect(sent().at(-1)).toEqual({ refresh: false })
    expect(
      screen.getByRole('link', { name: 'Create email' })
    ).toBeInTheDocument()
    await act(async () => vi.advanceTimersByTimeAsync(60_000))
    expect(call).toHaveBeenCalledTimes(3)
  })

  it('never asks for a new read for a teammate', async () => {
    answer({ stale: true })
    await show(false)
    expect(sent()).toEqual([{ refresh: false }])
    expect(screen.getByText(/They update when the owner/)).toBeInTheDocument()
  })

  it('says what went wrong and tries again by itself', async () => {
    answer({
      state: 'unavailable',
      opportunities: [],
      problem: 'Klaviyo asked GROS to slow down.',
      retry: true
    })
    answer({
      state: 'unavailable',
      opportunities: [],
      problem: 'Klaviyo asked GROS to slow down.',
      retry: true,
      refreshing: true
    })
    answer({})
    await show()
    expect(sent()).toEqual([{ refresh: false }, { refresh: true }])
    expect(screen.getByRole('alert')).toHaveTextContent('slow down')
    expect(screen.getByRole('link', { name: 'Check Klaviyo' })).toHaveAttribute(
      'href',
      '/settings#klaviyo'
    )
    await act(async () => vi.advanceTimersByTimeAsync(5000))
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('offers Try again when the page could not reach GROS', async () => {
    call.mockRejectedValueOnce(new Error(''))
    answer({})
    await show()
    await act(async () =>
      fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    )
    expect(
      screen.getByRole('link', { name: 'Create email' })
    ).toBeInTheDocument()
  })

  it('asks for Klaviyo when no live store is connected', async () => {
    answer({ state: 'connect', opportunities: [], source: null })
    await show()
    expect(
      screen.getByRole('link', { name: 'Connect Klaviyo' })
    ).toHaveAttribute('href', '/settings#klaviyo')
  })
})
