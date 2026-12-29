import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { BehindWindow } from './behind-window'

const segment = vi.hoisted(() => ({ now: null as string | null }))
vi.mock('next/navigation', async (original) => ({
  ...(await original<typeof import('next/navigation')>()),
  useSelectedLayoutSegment: () => segment.now
}))
afterEach(cleanup)

describe('the Popups page behind a window', () => {
  it('is the page itself while no window is open', () => {
    segment.now = null
    render(<BehindWindow>Your popups</BehindWindow>)
    const page = screen.getByText('Your popups')
    expect(page).not.toHaveAttribute('inert')
    expect(page).not.toHaveAttribute('aria-hidden')
  })

  it('stays on screen but out of reach under a window', () => {
    segment.now = 'new'
    render(<BehindWindow>Your popups</BehindWindow>)
    const page = screen.getByText('Your popups')
    expect(page).toHaveAttribute('inert')
    expect(page).toHaveAttribute('aria-hidden', 'true')
  })
})
