import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SetupActivity } from './setup-activity'

beforeEach(() => vi.useFakeTimers())
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('setup reader activity', () => {
  it('rotates only the visual words while the real source status stays stable', () => {
    render(<SetupActivity working source="Listening to your customers" />)
    expect(screen.getByText('Learning')).toBeVisible()
    act(() => vi.advanceTimersByTime(3200))
    expect(screen.getByText('Internalizing')).toBeVisible()
    expect(screen.getByRole('status')).toHaveTextContent(
      'Listening to your customers'
    )
    expect(screen.getByText('Internalizing').closest('p')).toHaveAttribute(
      'aria-hidden',
      'true'
    )
    expect(screen.queryByRole('progressbar')).toBeNull()
  })

  it('keeps queued work static and stops its timer when work stops', () => {
    const { rerender, unmount } = render(
      <SetupActivity working source="Getting to know your storefront" />
    )
    rerender(<SetupActivity working={false} source="Waiting to start" />)
    expect(screen.getByText('Queued up')).toBeVisible()
    expect(vi.getTimerCount()).toBe(0)
    act(() => vi.advanceTimersByTime(10000))
    expect(screen.queryByText('Internalizing')).toBeNull()
    rerender(<SetupActivity working source="Getting to know your storefront" />)
    expect(vi.getTimerCount()).toBe(1)
    unmount()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('respects reduced motion, including changes while setup is open', () => {
    let reduced = true
    let onChange: (() => void) | undefined
    const remove = vi.fn()
    vi.stubGlobal('matchMedia', () => ({
      get matches() {
        return reduced
      },
      addEventListener: (_event: string, listener: () => void) => {
        onChange = listener
      },
      removeEventListener: remove
    }))
    const { unmount } = render(
      <SetupActivity working source="Getting to know your products" />
    )
    expect(vi.getTimerCount()).toBe(0)
    act(() => vi.advanceTimersByTime(10000))
    expect(screen.getByText('Learning')).toBeVisible()
    act(() => {
      reduced = false
      onChange?.()
      vi.advanceTimersByTime(3200)
    })
    expect(screen.getByText('Internalizing')).toBeVisible()
    act(() => {
      reduced = true
      onChange?.()
    })
    expect(vi.getTimerCount()).toBe(0)
    unmount()
    expect(remove).toHaveBeenCalledWith('change', onChange)
  })

  it('does not cycle words in a hidden tab', () => {
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    render(<SetupActivity working source="Studying your email history" />)
    act(() => vi.advanceTimersByTime(6400))
    expect(screen.getByText('Learning')).toBeVisible()
  })
})
