import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor
} from '@testing-library/react'
const mocks = vi.hoisted(() => ({ from: vi.fn() }))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() })
}))
vi.mock('./from-action', () => ({ popupFrom: mocks.from }))
import { FromScreen } from './from-screen'

beforeEach(() => {
  mocks.from.mockReset()
  URL.createObjectURL = () => 'blob:popup'
  URL.revokeObjectURL = () => {}
})
afterEach(cleanup)
const button = () =>
  screen.getByRole<HTMLButtonElement>('button', { name: 'Make it mine' })
const link = () => screen.getByLabelText<HTMLInputElement>(/Or paste a link/)
const png = () => new File(['x'], 'shot.png', { type: 'image/png' })

describe('Seen one you like?', () => {
  it('sends the link and shows what went wrong', async () => {
    mocks.from.mockResolvedValue({ error: 'Take a screenshot of the popup.' })
    render(<FromScreen canEdit />)
    expect(button().disabled).toBe(true)
    fireEvent.change(link(), { target: { value: ' https://a.example.com ' } })
    fireEvent.click(button())
    expect(await screen.findByText(/Take a screenshot/)).toBeTruthy()
    expect((mocks.from.mock.calls[0]![0] as FormData).get('link')).toBe(
      'https://a.example.com'
    )
  })
  it('takes a pasted screenshot instead of the link', async () => {
    mocks.from.mockResolvedValue({ error: 'No' })
    render(<FromScreen canEdit />)
    fireEvent.change(link(), { target: { value: 'https://a.example.com' } })
    fireEvent.paste(window, { clipboardData: { files: [png()] } })
    expect(await screen.findByAltText('The popup you like')).toBeTruthy()
    expect(link().value).toBe('')
    fireEvent.click(button())
    await waitFor(() => expect(mocks.from).toHaveBeenCalled())
    const form = mocks.from.mock.calls[0]![0] as FormData
    expect(form.get('picture')).toBeInstanceOf(File)
    expect(form.get('link')).toBeNull()
  })
  it('refuses a file that is no picture, and staff only look', () => {
    const { rerender } = render(<FromScreen canEdit />)
    fireEvent.change(screen.getByLabelText('Picture of the popup'), {
      target: { files: [new File(['x'], 'a.pdf', { type: 'application/pdf' })] }
    })
    expect(screen.getByText('Use a PNG or JPG picture.')).toBeTruthy()
    rerender(<FromScreen canEdit={false} />)
    expect(link().disabled).toBe(true)
  })
})
