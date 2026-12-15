import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor
} from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
const check = vi.hoisted(() => vi.fn())
vi.mock('./conflict-actions', () => ({ checkOtherPopups: check }))
import { ConflictCheck } from './conflict-check'
const report = {
  forms: [],
  providers: [],
  issues: [],
  checkedAt: '2026-12-15',
  reviewKey: 'a'.repeat(64),
  needsReview: false
}
beforeEach(() => {
  check.mockReset()
  check.mockResolvedValue({ report })
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})
describe('other popup review', () => {
  it('finishes a quiet check without asking for unnecessary confirmation', async () => {
    const reviewed = vi.fn()
    render(<ConflictCheck id="popup" onReview={reviewed} />)
    await waitFor(() =>
      expect(reviewed).toHaveBeenLastCalledWith(report.reviewKey)
    )
    expect(screen.getByText(/Delayed, targeted, custom/)).toBeVisible()
    expect(screen.queryByRole('checkbox')).toBeNull()
  })
  it('requires explicit review for evidence and invalidates it on recheck', async () => {
    check.mockResolvedValue({
      report: { ...report, providers: ['Privy'], needsReview: true }
    })
    const reviewed = vi.fn()
    render(<ConflictCheck id="popup" onReview={reviewed} />)
    const checkbox = await screen.findByRole('checkbox')
    expect(reviewed).toHaveBeenLastCalledWith(null)
    fireEvent.click(checkbox)
    expect(reviewed).toHaveBeenLastCalledWith(report.reviewKey)
    expect(screen.getByText(/does not confirm a popup is active/)).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Check again' }))
    await waitFor(() => expect(screen.getByRole('checkbox')).not.toBeChecked())
    expect(reviewed).toHaveBeenLastCalledWith(null)
  })
  it('times out and ignores a late answer instead of staying in a loading state', async () => {
    vi.useFakeTimers()
    let resolve!: (value: unknown) => void
    check.mockReturnValue(
      new Promise((done) => {
        resolve = done
      })
    )
    const reviewed = vi.fn()
    render(<ConflictCheck id="popup" onReview={reviewed} />)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000)
    })
    expect(screen.getByRole('alert')).toHaveTextContent('took too long')
    await act(async () => resolve({ report }))
    expect(reviewed).toHaveBeenLastCalledWith(null)
  })
})
