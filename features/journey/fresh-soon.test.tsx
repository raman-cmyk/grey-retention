import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const refresh = vi.hoisted(() => vi.fn())
const router = vi.hoisted(() => ({ refresh }))
vi.mock('next/navigation', async (original) => ({
  ...(await original<object>()),
  useRouter: () => router
}))
import { agoWords, Updating } from './parts'

beforeEach(() => {
  vi.useFakeTimers()
  refresh.mockClear()
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

it('says when it was read, looks for the new read, and stops (FLOW-SPEED-001)', () => {
  const at = Date.now() - 3 * 3_600_000
  render(<Updating view={{ state: 'ready', updating: true, at }} />)
  expect(screen.getByRole('status')).toHaveTextContent(
    'From Klaviyo, 3 hours ago. Getting the newest now'
  )
  act(() => vi.advanceTimersByTime(5_000))
  expect(refresh).toHaveBeenCalledTimes(1)
  for (let i = 0; i < 10; i++) act(() => vi.advanceTimersByTime(60_000))
  expect(refresh).toHaveBeenCalledTimes(5)
  expect(screen.getByRole('status')).toHaveTextContent(/hours ago$/)
})

it('says nothing about a read of just now', () => {
  render(<Updating view={{ state: 'ready', updating: false, at: 1 }} />)
  expect(screen.queryByRole('status')).toBeNull()
})

it('counts minutes, hours and days', () => {
  const m = 60_000
  expect(
    [0, 1, 12, 60, 47 * 60, 72 * 60].map((n) => agoWords(0, n * m))
  ).toEqual([
    '1 minute ago',
    '1 minute ago',
    '12 minutes ago',
    '1 hour ago',
    '47 hours ago',
    '3 days ago'
  ])
})
