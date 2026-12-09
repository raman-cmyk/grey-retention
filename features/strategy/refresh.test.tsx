import { Suspense, useState } from 'react'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const router = vi.hoisted(() => ({ refresh: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => router }))
import { KeepFresh } from './refresh'

beforeEach(() => {
  vi.useFakeTimers()
  router.refresh.mockReset()
  Object.defineProperty(document, 'hidden', {
    configurable: true,
    value: false
  })
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('KeepFresh route polling', () => {
  it('waits three seconds, shows the slow notice at thirty seconds and stops after two minutes', () => {
    render(<KeepFresh />)
    act(() => vi.advanceTimersByTime(2999))
    expect(router.refresh).not.toHaveBeenCalled()
    act(() => vi.advanceTimersByTime(1))
    expect(router.refresh).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('status')).toBeNull()
    // Separate browser ticks allow each transition to complete before the next.
    for (let tick = 1; tick < 10; tick++)
      act(() => vi.advanceTimersByTime(3000))
    expect(screen.getByRole('status')).toHaveTextContent(
      'taking longer than usual'
    )
    for (let tick = 10; tick < 45; tick++)
      act(() => vi.advanceTimersByTime(3000))
    expect(router.refresh).toHaveBeenCalledTimes(40)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('does not overlap slow route transitions or replace an input while the route is waiting', async () => {
    let release!: () => void
    const wait = new Promise<void>((resolve) => {
      release = resolve
    })
    let finished = false
    function RouteData({ version }: { version: number }) {
      if (version > 0 && !finished) throw wait
      return <p>Read {version}</p>
    }
    function Page() {
      const [version, setVersion] = useState(0)
      router.refresh.mockImplementation(() => setVersion((value) => value + 1))
      return (
        <>
          <KeepFresh />
          <input aria-label="Campaign name" defaultValue="Draft" />
          <Suspense fallback={<p>Waiting</p>}>
            <RouteData version={version} />
          </Suspense>
        </>
      )
    }
    render(<Page />)
    const input = screen.getByRole('textbox')
    fireEvent.change(input, { target: { value: 'My unfinished campaign' } })
    act(() => vi.advanceTimersByTime(3000))
    expect(router.refresh).toHaveBeenCalledTimes(1)
    for (let tick = 0; tick < 10; tick++)
      act(() => vi.advanceTimersByTime(3000))
    fireEvent(document, new Event('visibilitychange'))
    fireEvent(document, new Event('visibilitychange'))
    expect(router.refresh).toHaveBeenCalledTimes(1)
    expect(input).toHaveValue('My unfinished campaign')
    expect(screen.getByText('Read 0')).toBeVisible()
    await act(async () => {
      finished = true
      release()
      await wait
    })
    expect(screen.getByText('Read 1')).toBeVisible()
    act(() => vi.advanceTimersByTime(3000))
    expect(router.refresh).toHaveBeenCalledTimes(2)
    expect(input).toHaveValue('My unfinished campaign')
  })

  it('never requests in a hidden tab and resumes once on visibility even after the polling window', () => {
    Object.defineProperty(document, 'hidden', {
      configurable: true,
      value: true
    })
    render(<KeepFresh />)
    for (let tick = 0; tick < 45; tick++)
      act(() => vi.advanceTimersByTime(3000))
    fireEvent(document, new Event('visibilitychange'))
    expect(router.refresh).not.toHaveBeenCalled()
    Object.defineProperty(document, 'hidden', {
      configurable: true,
      value: false
    })
    fireEvent(document, new Event('visibilitychange'))
    expect(router.refresh).toHaveBeenCalledTimes(1)
  })

  it('removes the timer and visibility listener when the working view closes', () => {
    const { unmount } = render(<KeepFresh />)
    unmount()
    act(() => vi.advanceTimersByTime(3000))
    fireEvent(document, new Event('visibilitychange'))
    expect(router.refresh).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
  })
})
