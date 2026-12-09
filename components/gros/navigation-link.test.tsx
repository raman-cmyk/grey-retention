import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { AnchorHTMLAttributes } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
const status = vi.hoisted(() => ({ pending: false }))
vi.mock('next/link', async (original) => ({
  ...(await original<typeof import('next/link')>()),
  default: ({
    prefetch,
    ...props
  }: AnchorHTMLAttributes<HTMLAnchorElement> & {
    prefetch?: boolean | null | 'auto'
  }) => (
    <a
      {...props}
      data-prefetch={prefetch === undefined ? 'auto' : String(prefetch)}
    />
  ),
  useLinkStatus: () => status
}))
import { NavigationLink } from './navigation-link'

afterEach(() => {
  cleanup()
  status.pending = false
  vi.useRealTimers()
  Object.defineProperty(navigator, 'connection', {
    configurable: true,
    value: undefined
  })
})

describe('GROS pending navigation', () => {
  it('keeps ordinary href, current state, children and prefetching behavior', () => {
    render(
      <NavigationLink href="/plan" aria-current="page">
        Plan
      </NavigationLink>
    )
    expect(screen.getByRole('link', { name: 'Plan' })).toHaveAttribute(
      'href',
      '/plan'
    )
    expect(screen.getByRole('link', { name: 'Plan' })).toHaveAttribute(
      'aria-current',
      'page'
    )
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('acknowledges pending navigation and clears feedback when it completes or is cancelled', () => {
    const { rerender } = render(
      <NavigationLink href="/plan">Plan</NavigationLink>
    )
    status.pending = true
    rerender(<NavigationLink href="/plan">Plan</NavigationLink>)
    expect(screen.getByRole('status')).toHaveTextContent('Opening…')
    expect(screen.getByRole('status')).toHaveAttribute(
      'data-navigation-pending'
    )
    expect(screen.getByRole('link')).toHaveAttribute('href', '/plan')
    status.pending = false
    rerender(<NavigationLink href="/plan">Plan</NavigationLink>)
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('prefetches the full destination after deliberate hover, without warming links crossed in passing', () => {
    vi.useFakeTimers()
    render(
      <NavigationLink href="/plan" prefetchOnIntent>
        Campaigns
      </NavigationLink>
    )
    const link = screen.getByRole('link')
    expect(link).toHaveAttribute('data-prefetch', 'auto')
    fireEvent.mouseEnter(link)
    act(() => vi.advanceTimersByTime(50))
    fireEvent.mouseLeave(link)
    act(() => vi.advanceTimersByTime(100))
    expect(link).toHaveAttribute('data-prefetch', 'auto')
    fireEvent.mouseEnter(link)
    act(() => vi.advanceTimersByTime(100))
    expect(link).toHaveAttribute('data-prefetch', 'true')
  })

  it('warms a keyboard or touch destination and keeps caller handlers', () => {
    const focus = vi.fn()
    const touch = vi.fn()
    const { rerender } = render(
      <NavigationLink href="/plan" prefetchOnIntent onFocus={focus}>
        Campaigns
      </NavigationLink>
    )
    fireEvent.focus(screen.getByRole('link'))
    expect(focus).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('link')).toHaveAttribute('data-prefetch', 'true')
    rerender(
      <NavigationLink href="/brand" prefetchOnIntent onTouchStart={touch}>
        Brand
      </NavigationLink>
    )
    expect(screen.getByRole('link')).toHaveAttribute('data-prefetch', 'auto')
    fireEvent.touchStart(screen.getByRole('link'))
    expect(touch).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('link')).toHaveAttribute('data-prefetch', 'true')
  })

  it('respects disabled prefetch, current destinations and callers preventing warming', () => {
    const { rerender } = render(
      <NavigationLink href="/plan" prefetchOnIntent prefetch={false}>
        Campaigns
      </NavigationLink>
    )
    fireEvent.focus(screen.getByRole('link'))
    expect(screen.getByRole('link')).toHaveAttribute('data-prefetch', 'false')
    rerender(
      <NavigationLink href="/plan" prefetchOnIntent aria-current="page">
        Campaigns
      </NavigationLink>
    )
    fireEvent.focus(screen.getByRole('link'))
    expect(screen.getByRole('link')).toHaveAttribute('data-prefetch', 'auto')
    rerender(
      <NavigationLink
        href="/plan"
        prefetchOnIntent
        onFocus={(event) => event.preventDefault()}
      >
        Campaigns
      </NavigationLink>
    )
    fireEvent.focus(screen.getByRole('link'))
    expect(screen.getByRole('link')).toHaveAttribute('data-prefetch', 'auto')
  })

  it.each([
    { saveData: true },
    { effectiveType: '2g' },
    { effectiveType: 'slow-2g' }
  ])('avoids extra downloads on a constrained connection: %j', (connection) => {
    Object.defineProperty(navigator, 'connection', {
      configurable: true,
      value: connection
    })
    render(
      <NavigationLink href="/plan" prefetchOnIntent>
        Campaigns
      </NavigationLink>
    )
    fireEvent.focus(screen.getByRole('link'))
    expect(screen.getByRole('link')).toHaveAttribute('data-prefetch', 'auto')
  })

  it('cancels an unfinished hover when the destination changes or unmounts', () => {
    vi.useFakeTimers()
    const { rerender, unmount } = render(
      <NavigationLink href="/plan" prefetchOnIntent>
        Campaigns
      </NavigationLink>
    )
    fireEvent.mouseEnter(screen.getByRole('link'))
    rerender(
      <NavigationLink href="/brand" prefetchOnIntent>
        Brand
      </NavigationLink>
    )
    act(() => vi.advanceTimersByTime(100))
    expect(screen.getByRole('link')).toHaveAttribute('data-prefetch', 'auto')
    fireEvent.mouseEnter(screen.getByRole('link'))
    expect(vi.getTimerCount()).toBe(1)
    unmount()
    expect(vi.getTimerCount()).toBe(0)
  })
})
