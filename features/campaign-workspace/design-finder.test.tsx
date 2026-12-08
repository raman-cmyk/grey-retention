import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
const mocks = vi.hoisted(() => ({ search: vi.fn() }))
vi.mock('./design-search', () => ({ searchCampaignDesigns: mocks.search }))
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
