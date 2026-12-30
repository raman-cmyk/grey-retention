import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import {
  installDialogPolyfill,
  pressEscapeOn
} from '@/tests/helpers/dialog-polyfill'
import { FixHere, type FixOption } from './fix-here'

beforeEach(installDialogPolyfill)
afterEach(cleanup)

const link: FixOption = {
  key: 'see',
  title: 'Look at your products',
  label: 'See products',
  href: '/brand/products'
}
const show = (options: FixOption[], saved?: string) => {
  const onClose = vi.fn()
  render(
    <FixHere
      open
      title="This email needs a product"
      reason="GROS has none ready"
      options={options}
      saved={saved}
      onClose={onClose}
    />
  )
  return onClose
}

it('shows one thing being done, holds the rest, then says why it failed', async () => {
  let fail!: (e: Error) => void
  const onChoose = vi.fn(
    () => new Promise<void>((_, reject) => (fail = reject))
  )
  show([
    { key: 'a', title: 'Use the new photo', label: 'Use it', onChoose },
    { key: 'b', title: 'Another way', label: 'Switch', onChoose }
  ])
  expect(
    screen.getByRole('dialog', { name: 'This email needs a product' })
  ).toHaveAccessibleDescription('GROS has none ready')
  await userEvent.click(screen.getByRole('button', { name: 'Use it' }))
  expect(screen.getByRole('button', { name: 'Use it' })).toHaveAttribute(
    'aria-busy',
    'true'
  )
  expect(screen.getByRole('status')).toHaveClass('sr-only')
  expect(screen.getByRole('button', { name: 'Switch' })).toBeDisabled()
  fail(new Error('x'))
  expect(await screen.findByText(/did not work just now/)).toBeVisible()
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Switch' })).toBeEnabled()
  )
  expect(onChoose).toHaveBeenCalledOnce()
})

it('says the work is saved only when told so, and keeps unsaved work open', () => {
  show([link])
  expect(screen.queryByText(/is saved/)).toBeNull()
  expect(screen.getByRole('link')).toHaveAttribute('target', '_blank')
  cleanup()
  show([link], 'Your campaign is saved')
  expect(screen.getByText('Your campaign is saved')).toBeVisible()
  expect(screen.getByRole('link')).not.toHaveAttribute('target')
})

it('closes without choosing', async () => {
  const onClose = show([link])
  await userEvent.click(screen.getByRole('button', { name: 'Not now' }))
  expect(onClose).toHaveBeenCalledOnce()
})

it('Escape closes it and never the dialog around it', () => {
  const onClose = vi.fn()
  const around = vi.fn()
  render(
    <dialog open onCancel={around} onClose={around}>
      <FixHere
        open
        title="This email needs a product"
        reason="GROS has none ready"
        options={[link]}
        onClose={onClose}
      />
    </dialog>
  )
  pressEscapeOn(
    screen.getByRole('dialog', {
      name: 'This email needs a product'
    }) as HTMLDialogElement
  )
  expect(onClose).toHaveBeenCalledOnce()
  expect(around).not.toHaveBeenCalled()
})
