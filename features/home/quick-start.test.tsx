import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { fireEvent } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { QuickStart } from './quick-start'
afterEach(cleanup)
describe('Home starting points', () => {
  it('uses the selected month rather than a fixed 15-day request', async () => {
    const choose = vi.fn()
    render(<QuickStart onChoose={choose} />)
    expect(
      screen.queryByRole('button', { name: 'Understand results' })
    ).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Plan a month' }))
    fireEvent.change(screen.getByLabelText('Month'), {
      target: { value: '2027-02' }
    })
    await userEvent.click(
      screen.getByRole('button', { name: 'Start planning' })
    )
    expect(choose).toHaveBeenCalledWith(
      expect.stringContaining('February 2027')
    )
    expect(choose).toHaveBeenCalledWith(expect.stringContaining('review'))
    expect(screen.queryByLabelText('Month')).toBeNull()
  })
  it('turns a launch into a brief and offers email choices', async () => {
    const choose = vi.fn()
    render(<QuickStart onChoose={choose} />)
    await userEvent.click(
      screen.getByRole('button', { name: 'Launch a campaign sequence' })
    )
    await userEvent.type(
      screen.getByLabelText('Launch or event'),
      'Spring collection'
    )
    await userEvent.click(
      screen.getByRole('button', { name: 'Build the brief' })
    )
    expect(choose).toHaveBeenCalledWith(
      expect.stringContaining('Spring collection')
    )
    await userEvent.click(
      screen.getByRole('button', { name: 'Pick an email to send' })
    )
    await userEvent.click(
      screen.getByRole('button', { name: /Customer story/ })
    )
    expect(choose).toHaveBeenLastCalledWith(
      expect.stringContaining('do not invent a testimonial')
    )
  })
})
