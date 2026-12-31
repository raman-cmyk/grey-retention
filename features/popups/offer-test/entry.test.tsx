import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { OfferTestEntry } from './entry'

const props = {
  popupId: 'p1',
  offer: { mode: 'none' as const },
  test: null,
  live: true,
  dirty: false,
  disabled: false
}

afterEach(cleanup)

describe('the offer test row in the editor (POP-OFFER-TEST-001)', () => {
  it('opens the test, or says why it cannot start yet', () => {
    const onOpen = vi.fn()
    const { rerender } = render(<OfferTestEntry {...props} onOpen={onOpen} />)
    fireEvent.click(screen.getByRole('button'))
    expect(onOpen).toHaveBeenCalledOnce()
    rerender(<OfferTestEntry {...props} live={false} onOpen={onOpen} />)
    expect(screen.getByRole('button')).toBeDisabled()
    expect(screen.getByText('Once your popup is live')).toBeVisible()
    rerender(<OfferTestEntry {...props} dirty onOpen={onOpen} />)
    expect(screen.getByText('Go live with your changes first')).toBeVisible()
  })
  it('keeps a running test open to look at, also with unsaved changes', () => {
    render(
      <OfferTestEntry
        {...props}
        dirty
        test={{ status: 'running', words: '10% off vs Free shipping' }}
        onOpen={vi.fn()}
      />
    )
    expect(screen.getByRole('button')).toBeEnabled()
    expect(screen.getByText('Testing two offers')).toBeVisible()
  })
})
