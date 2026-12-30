import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { usePressed } from './use-pressed'

afterEach(cleanup)

function Pair({ busy }: { busy: boolean }) {
  const working = usePressed(busy)
  return (
    <>
      <button {...working('save')}>Save</button>
      <button {...working('publish')}>Publish</button>
    </>
  )
}

it('marks only the pressed button, and only while the work runs', () => {
  const { rerender } = render(<Pair busy={false} />)
  const save = screen.getByRole('button', { name: 'Save' })
  const publish = screen.getByRole('button', { name: 'Publish' })
  fireEvent.click(publish)
  expect(publish).toHaveAttribute('aria-busy', 'false')
  rerender(<Pair busy />)
  expect(publish).toHaveAttribute('aria-busy', 'true')
  expect(save).toHaveAttribute('aria-busy', 'false')
  rerender(<Pair busy={false} />)
  expect(publish).toHaveAttribute('aria-busy', 'false')
})
