import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

import AppError from '@/app/error'
import AppNotFound from '@/app/not-found'
import AuthError from './error'
import AuthLoading from './loading'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('sign-in screens and the app-wide pages (UI-AUTH)', () => {
  it('opens in the website look with the mark alone, busy, with no main', () => {
    const { container } = render(<AuthLoading />)
    // No website links: admin and designer sign-in open here too.
    expect(screen.queryByRole('link', { name: 'Get early access' })).toBeNull()
    expect(screen.getByText('Opening')).toBeInTheDocument()
    expect(container.querySelector('main')).toBeNull()
    expect(container.querySelector('[aria-busy="true"]')).not.toBeNull()
  })

  it('says a sign-in screen did not open, with Try again', async () => {
    const retry = vi.fn()
    render(<AuthError retry={retry} />)
    expect(screen.getByRole('alert')).toHaveTextContent('Page did not open')
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(retry).toHaveBeenCalledOnce()
  })

  it('answers an unknown address in the website look, with Home and the website (SITE-002)', () => {
    const { container } = render(<AppNotFound />)
    expect(container.firstElementChild?.className).toContain('gros')
    expect(
      screen.getByRole('heading', { level: 1, name: 'Page not found' })
    ).toBeVisible()
    const main = within(screen.getByRole('main'))
    expect(main.getByRole('link', { name: 'Back to Home' })).toHaveAttribute(
      'href',
      '/home'
    )
    expect(
      main.getByRole('link', { name: 'Go to the website' })
    ).toHaveAttribute('href', '/')
    // A signed-in owner can land here too: no sign-up in the top bar.
    expect(
      within(screen.getByRole('navigation', { name: 'Website' })).getAllByRole(
        'link'
      )
    ).toHaveLength(1)
    expect(screen.queryByRole('link', { name: /early access/ })).toBeNull()
  })

  it('says a page did not open, that saved work is safe, and retries', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const retry = vi.fn()
    const { container } = render(
      <AppError error={new Error('boom')} retry={retry} />
    )
    expect(container.firstElementChild?.className).toContain('gros')
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Page did not openWe could not open this page just now. What you saved is safe.'
    )
    expect(screen.queryByText('boom')).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(retry).toHaveBeenCalledOnce()
    expect(screen.queryByText(/^Reference:/)).toBeNull()
  })

  it('shows the error reference under the card when there is one', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    render(
      <AppError
        error={Object.assign(new Error('boom'), { digest: 'abc123' })}
        retry={() => {}}
      />
    )
    expect(screen.getByText('Reference: abc123')).toBeVisible()
  })
})
