import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeAll, expect, it, vi } from 'vitest'
import {
  installDialogPolyfill,
  pressEscapeOn
} from '@/tests/helpers/dialog-polyfill'
import { OriginalEmailPreview } from './original-email-preview'

beforeAll(installDialogPolyfill)
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})
it('opens a scrollable full original from the card, keeps both frames sandboxed, and closes with Escape', async () => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    }
  )
  const html = '<p>Original email</p>'
  render(<OriginalEmailPreview title="New collection" html={html} />)
  const thumbnail = screen.getByTitle('Preview: New collection')
  expect(thumbnail).toHaveAttribute('srcdoc', html)
  expect(thumbnail).toHaveAttribute('sandbox', '')
  expect(thumbnail).toHaveAttribute('referrerpolicy', 'no-referrer')
  expect(screen.queryByTitle('Full email: New collection')).toBeNull()
  await userEvent.click(
    screen.getByRole('button', { name: 'View full email: New collection' })
  )
  const dialog = screen.getByRole('dialog', { name: 'New collection' })
  const full = within(dialog).getByTitle('Full email: New collection')
  expect(full).toHaveAttribute('srcdoc', html)
  expect(full).toHaveAttribute('sandbox', '')
  pressEscapeOn(dialog as HTMLDialogElement)
  expect(screen.queryByTitle('Full email: New collection')).toBeNull()
})
