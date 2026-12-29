import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
const mocks = vi.hoisted(() => ({ search: vi.fn(), holiday: vi.fn() }))
vi.mock('./design-search', () => ({
  searchCampaignDesigns: mocks.search,
  searchHolidayDesigns: mocks.holiday
}))
import { DesignFinder } from './design-finder'
beforeEach(() => vi.clearAllMocks())
afterEach(cleanup)
it('shows search progress, an honest empty result and a retryable failure', async () => {
  let resolve!: (value: unknown) => void
  mocks.search.mockImplementationOnce(
    () =>
      new Promise((r) => {
        resolve = r
      })
  )
  render(<DesignFinder choose={vi.fn()} />)
  fireEvent.click(screen.getByRole('button', { name: 'Restock' }))
  expect(screen.getByRole('textbox')).toHaveValue('Restock')
  expect(screen.getByRole('status')).toHaveTextContent('Finding designs')
  await act(async () => resolve({ items: [], error: null }))
  expect(screen.getByText(/No matching designs yet/)).toBeInTheDocument()
  mocks.search.mockRejectedValueOnce(Error('network'))
  fireEvent.click(screen.getByRole('button', { name: 'Find designs' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Try again')
})
it('ignores a slow old response after a newer query finishes', async () => {
  let older!: (value: unknown) => void
  mocks.search
    .mockImplementationOnce(
      () =>
        new Promise((r) => {
          older = r
        })
    )
    .mockResolvedValueOnce({ items: [], error: null })
  render(<DesignFinder choose={vi.fn()} />)
  fireEvent.click(screen.getByRole('button', { name: 'Restock' }))
  fireEvent.click(screen.getByRole('button', { name: 'Sale' }))
  await screen.findByText(/No matching designs yet/)
  await act(async () => older({ items: [], error: 'Old failure' }))
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  expect(screen.getByRole('textbox')).toHaveValue('Sale')
})

it('submits a design search from the Campaigns shelf and clears it back to browse', async () => {
  mocks.search.mockResolvedValue({ items: [], error: null })
  render(<DesignFinder choose={vi.fn()} shelf autoBrowse />)
  await screen.findByText(
    'Designs from your competitor library will appear here.'
  )
  const input = screen.getByRole('searchbox', { name: 'Search email designs' })
  fireEvent.change(input, { target: { value: ' winter gift ' } })
  fireEvent.submit(screen.getByRole('search'))
  expect(await screen.findByText('No matching designs yet.')).toBeVisible()
  expect(mocks.search).toHaveBeenLastCalledWith('winter gift')
  fireEvent.change(input, { target: { value: '' } })
  expect(
    await screen.findByText(
      'Designs from your competitor library will appear here.'
    )
  ).toBeVisible()
  expect(mocks.search).toHaveBeenLastCalledWith('')
})

it('says when only other holidays have designs, and comes back to them after a search', async () => {
  mocks.holiday.mockResolvedValue({
    items: [
      {
        id: 'x',
        subject: 'Christmas gifts',
        source: 'Fixture brand',
        channel: 'email_design',
        html: '<h1>Tree</h1>',
        text: '',
        otherHoliday: true
      }
    ],
    error: null
  })
  mocks.search.mockResolvedValue({ items: [], error: null })
  render(<DesignFinder choose={vi.fn()} gallery autoBrowse holiday="Easter" />)
  expect(
    await screen.findByText(
      'No Easter designs yet. These are from other holidays.'
    )
  ).toBeVisible()
  fireEvent.change(screen.getByRole('searchbox'), {
    target: { value: 'boots' }
  })
  fireEvent.submit(screen.getByRole('search'))
  expect(await screen.findByText('No matching designs yet.')).toBeVisible()
  expect(mocks.search).toHaveBeenCalledWith('boots')
  fireEvent.click(screen.getByRole('button', { name: 'Holiday' }))
  expect(
    await screen.findByRole('button', { name: 'Christmas gifts' })
  ).toBeVisible()
  expect(mocks.holiday).toHaveBeenCalledTimes(2)
})
