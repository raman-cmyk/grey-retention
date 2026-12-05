import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
const status = vi.hoisted(() => ({ pending: false }))
vi.mock('next/link', async (original) => ({
  ...(await original<typeof import('next/link')>()),
  useLinkStatus: () => status
}))
import { NavigationLink } from './navigation-link'

afterEach(() => {
  cleanup()
  status.pending = false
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
})
