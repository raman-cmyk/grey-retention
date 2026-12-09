import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { DisplayMode } from './display-mode'
import { parseContent, type PopupContent } from './content'

const mocks = vi.hoisted(() => ({ edit: vi.fn() }))
vi.mock('./edit-action', () => ({ editPopup: mocks.edit }))
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})
const base = () =>
  parseContent({ display: { delaySeconds: 8, dismissDays: 14 } }).content
function Harness({ disabled = false }: { disabled?: boolean }) {
  const [content, change] = useState<PopupContent>(base())
  return (
    <>
      <DisplayMode
        content={content}
        change={change}
        readOnly={disabled}
        id="popup"
        revision={2}
      />
      <output>{JSON.stringify(content.display)}</output>
    </>
  )
}
describe('popup display mode', () => {
  it('switches modes without spending AI or changing the existing rules', () => {
    render(<Harness />)
    expect(screen.getByRole('radio', { name: /Manual control/ })).toBeChecked()
    fireEvent.click(screen.getByRole('radio', { name: /Let AI optimize/ }))
    expect(screen.getByText('8 seconds')).toBeVisible()
    expect(screen.getByText('Wait 14 days')).toBeVisible()
    expect(mocks.edit).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('radio', { name: /Manual control/ }))
    expect(screen.getByRole('status')).toHaveTextContent('"delaySeconds":8')
  })
  it('requests one validated recommendation and applies it to the draft', async () => {
    mocks.edit.mockResolvedValue({
      content: { ...base(), display: { ...base().display, delaySeconds: 12 } },
      message: 'Give shoppers time to browse.'
    })
    render(<Harness />)
    fireEvent.click(screen.getByRole('radio', { name: /Let AI optimize/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Optimize display' }))
    expect(await screen.findByText('12 seconds')).toBeVisible()
    expect(screen.getByText('Give shoppers time to browse.')).toBeVisible()
    expect(mocks.edit).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ intent: 'display', expected: 2 })
    )
  })
  it('keeps settings on failure and permits no staff changes', async () => {
    mocks.edit.mockRejectedValue(new Error('offline'))
    const view = render(<Harness />)
    fireEvent.click(screen.getByRole('radio', { name: /Let AI optimize/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Optimize display' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Your settings have not changed'
    )
    expect(screen.getByText('8 seconds')).toBeVisible()
    view.unmount()
    render(<Harness disabled />)
    expect(
      screen.getByRole('radio', { name: /Let AI optimize/ })
    ).toBeDisabled()
  })
})
