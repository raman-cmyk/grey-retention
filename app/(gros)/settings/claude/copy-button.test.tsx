import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CopyButton } from './copy-button'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('Claude settings copy controls', () => {
  it('copies the full task prompt and announces success', async () => {
    const user = userEvent.setup()
    const value = 'Check for jobs.\nStop if there are none.'
    render(<CopyButton value={value} label="Copy prompt" kind="outline" />)

    await user.click(screen.getByRole('button', { name: 'Copy prompt' }))

    expect(await navigator.clipboard.readText()).toBe(value)
    expect(screen.getByRole('status')).toHaveTextContent('Copied to clipboard.')
  })

  it('offers manual copying if clipboard access fails', async () => {
    const user = userEvent.setup()
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValueOnce(
      new Error('Clipboard unavailable')
    )
    render(
      <CopyButton value="gros-claude" label="Copy Client ID" kind="quiet" />
    )

    await user.click(screen.getByRole('button', { name: 'Copy Client ID' }))

    expect(screen.getByRole('status')).toHaveTextContent(
      'Select the text and copy it.'
    )
  })
})
