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
function Harness({ disabled = false }: { disabled?: boolean }) {
  const [content, change] = useState<PopupContent>(
    parseContent({ display: { delaySeconds: 8, dismissDays: 14 } }).content
  )
  return (
    <>
      <DisplayMode content={content} change={change} readOnly={disabled} />
      <output>{JSON.stringify(content.display)}</output>
    </>
  )
}
describe('popup display mode', () => {
  it('defaults to automatic and preserves rules when switching without spending AI', () => {
    render(<Harness />)
    expect(screen.getByRole('radio', { name: 'Automatic' })).toBeChecked()
    fireEvent.click(screen.getByRole('radio', { name: 'Manual' }))
    expect(screen.getByRole('radio', { name: 'Manual' })).toBeChecked()
    expect(screen.getByRole('status')).toHaveTextContent('"delaySeconds":8')
    expect(screen.getByRole('status')).toHaveTextContent('"dismissDays":14')
    fireEvent.click(screen.getByRole('radio', { name: 'Automatic' }))
    expect(mocks.edit).not.toHaveBeenCalled()
  })
  it('keeps an explicit saved manual mode and denies staff changes', () => {
    expect(
      parseContent({ display: { mode: 'manual' } }).content.display.mode
    ).toBe('manual')
    render(<Harness disabled />)
    expect(screen.getByRole('radio', { name: 'Manual' })).toBeDisabled()
  })
})
