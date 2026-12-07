import { act, cleanup, render } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
const router = vi.hoisted(() => ({ refresh: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => router }))
import { CuratedRefresh } from './curated-refresh'
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.clearAllMocks()
})
it('refreshes ratings while visible and on return from the Sheet, and leaves an edited field alone', () => {
  vi.useFakeTimers()
  let visibility = 'visible'
  vi.spyOn(document, 'visibilityState', 'get').mockImplementation(
    () => visibility as DocumentVisibilityState
  )
  const { unmount } = render(
    <>
      <CuratedRefresh />
      <input aria-label="Search" />
    </>
  )
  act(() => vi.advanceTimersByTime(45_000))
  expect(router.refresh).toHaveBeenCalledTimes(1)
  const input = document.querySelector('input')!
  input.focus()
  act(() => vi.advanceTimersByTime(45_000))
  expect(router.refresh).toHaveBeenCalledTimes(1)
  input.blur()
  visibility = 'hidden'
  act(() => vi.advanceTimersByTime(45_000))
  expect(router.refresh).toHaveBeenCalledTimes(1)
  visibility = 'visible'
  act(() => document.dispatchEvent(new Event('visibilitychange')))
  expect(router.refresh).toHaveBeenCalledTimes(2)
  unmount()
  act(() => vi.advanceTimersByTime(45_000))
  expect(router.refresh).toHaveBeenCalledTimes(2)
})
