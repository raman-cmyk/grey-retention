import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { PublishReview } from './publish-review'

const blockers = [
  { field: 'privacyUrl', message: 'Add a link to your privacy policy.' },
  { field: 'list', message: 'Choose the Klaviyo list sign-ups should join.' }
]

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '')
  }
})
afterEach(cleanup)

describe('popup publication review', () => {
  it('opens the exact missing setting without attempting publication', () => {
    const onFix = vi.fn()
    const onPublish = vi.fn()
    render(
      <PublishReview
        blockers={blockers}
        warnings={[]}
        connected
        pending={false}
        onClose={vi.fn()}
        onPublish={onPublish}
        onFix={onFix}
      />
    )

    expect(
      screen.getByRole('dialog', { name: 'Publish to Klaviyo' })
    ).toBeVisible()
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Fix: Add a link to your privacy policy.'
      })
    )
    expect(onFix).toHaveBeenLastCalledWith('privacyUrl')
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Fix: Choose the Klaviyo list sign-ups should join.'
      })
    )
    expect(onFix).toHaveBeenLastCalledWith('list')
    expect(onPublish).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Publish now' })).toBeDisabled()
  })

  it('keeps setup details readable when no setting handler is provided', () => {
    render(
      <PublishReview
        blockers={blockers}
        warnings={[]}
        connected
        pending={false}
        onClose={vi.fn()}
        onPublish={vi.fn()}
      />
    )
    expect(screen.getByText(blockers[0].message)).toBeVisible()
    expect(
      screen.queryByRole('button', { name: /^Fix:/ })
    ).not.toBeInTheDocument()
  })

  it('prevents changing settings or dismissing the dialog during publication', () => {
    const onFix = vi.fn()
    const onClose = vi.fn()
    const { rerender } = render(
      <PublishReview
        blockers={blockers}
        warnings={[]}
        connected
        pending
        onClose={onClose}
        onPublish={vi.fn()}
        onFix={onFix}
      />
    )
    const fix = screen.getByRole('button', {
      name: 'Fix: Add a link to your privacy policy.'
    })
    expect(fix).toBeDisabled()
    fireEvent.click(fix)
    fireEvent.click(screen.getByRole('button', { name: 'Back to editing' }))
    fireEvent(
      screen.getByRole('dialog'),
      new Event('cancel', { cancelable: true })
    )
    expect(onFix).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()

    rerender(
      <PublishReview
        blockers={blockers}
        warnings={[]}
        connected
        pending={false}
        onClose={onClose}
        onPublish={vi.fn()}
        onFix={onFix}
      />
    )
    fireEvent(
      screen.getByRole('dialog'),
      new Event('cancel', { cancelable: true })
    )
    expect(onClose).toHaveBeenCalledOnce()
  })
})
