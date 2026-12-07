import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('./actions', () => ({
  uploadGuidelineFile: vi.fn(async () => ({ message: 'Uploaded.' })),
  removeGuidelineFile: vi.fn(async () => ({ message: 'Removed.' }))
}))

import { removeGuidelineFile, uploadGuidelineFile } from './actions'
import { GuidelinesCard } from './guidelines-card'
import {
  guidelineLimits,
  type GuidelineFile,
  type GuidelinesReading
} from './guidelines'

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

const file = (n: number): GuidelineFile => ({
  id: `11111111-1111-4111-8111-11111111111${n}`,
  name: `Guide ${n}.pdf`,
  pages: n,
  bytes: 1536 * 1024,
  addedAt: '2026-12-01T10:00:00Z'
})
const card = (
  files: GuidelineFile[] | null,
  editor = true,
  reading: GuidelinesReading | null = null
) =>
  render(
    <GuidelinesCard
      view={files && { files, reading }}
      editor={editor}
      assistant="GROS"
      timezone="UTC"
    />
  )

describe('GuidelinesCard (BDI-004)', () => {
  it('says where the read of the files stands (BDI-004b)', () => {
    card([file(1)], true, { state: 'waiting' })
    expect(screen.getByRole('status')).toHaveTextContent(
      'GROS is reading your guidelines. This takes up to 15 minutes.'
    )
    cleanup()
    card([file(1)], false, {
      state: 'read',
      at: '2026-12-02T09:00:00Z',
      findings: 6,
      files: 1
    })
    expect(screen.getByRole('status')).toHaveTextContent(
      'GROS read your guidelines on Dec 2, 2026 and learned 6 things about your voice, customers and products. They go into your Brand book.'
    )
    cleanup()
    card([file(1)], true, { state: 'not_read', reason: 'no_model' })
    expect(screen.getByRole('status')).toHaveTextContent(
      "Not read yet: GROS's AI reader is not turned on for this workspace."
    )
    cleanup()
    // Nothing to say with no files, or before any read.
    card([], true, { state: 'waiting' })
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })

  it('lists the files and says honestly what is read from them', () => {
    card([file(1), file(2)])
    expect(
      screen.getByText(/Colors, fonts and logo rules are not read from it yet/)
    ).toBeInTheDocument()
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
    expect(screen.getByText('Guide 1.pdf')).toBeInTheDocument()
    expect(
      screen.getByText(/1 page · 1\.5 MB · Added Dec 1/)
    ).toBeInTheDocument()
    expect(screen.getByText(/2 pages/)).toBeInTheDocument()
  })

  it('uploads the picked PDF', async () => {
    const user = userEvent.setup()
    card([])
    expect(screen.getByText('No guidelines uploaded yet.')).toBeInTheDocument()
    const input = screen.getByLabelText(
      'Brand guidelines PDF'
    ) as HTMLInputElement
    expect(input).toHaveAttribute('accept', 'application/pdf,.pdf')
    const pdf = new File(['%PDF-1.7'], 'guide.pdf', { type: 'application/pdf' })
    await user.upload(input, pdf)
    // jsdom does not see the picked file as the required value, so the
    // form is submitted directly.
    fireEvent.submit(input.closest('form')!)
    await waitFor(() => expect(uploadGuidelineFile).toHaveBeenCalled())
    expect(input).toHaveAttribute('name', 'file')
    expect(await screen.findByText('Uploaded.')).toBeInTheDocument()
  })

  it('refuses a PDF over 4 MB in the browser, before it is sent', async () => {
    const user = userEvent.setup()
    card([])
    const input = screen.getByLabelText(
      'Brand guidelines PDF'
    ) as HTMLInputElement
    await user.upload(
      input,
      new File([new Uint8Array(guidelineLimits.bytes + 1)], 'big.pdf', {
        type: 'application/pdf'
      })
    )
    expect(input.validity.customError).toBe(true)
    expect(input.validationMessage).toMatch(/up to 4 MB/)
    await user.upload(input, new File(['%PDF-1.7'], 'guide.pdf'))
    expect(input.validity.customError).toBe(false)
  })

  it('removes a file by its id', async () => {
    const user = userEvent.setup()
    card([file(1)])
    await user.click(
      screen.getByRole('button', { name: 'Remove: Guide 1.pdf' })
    )
    const sent = vi.mocked(removeGuidelineFile).mock.calls[0]![1] as FormData
    expect(sent.get('id')).toBe(file(1).id)
  })

  it('offers no upload at 3 files, and none of it to staff', () => {
    card([file(1), file(2), file(3)])
    expect(screen.getByText(/the most we keep/)).toBeInTheDocument()
    expect(screen.queryByLabelText('Brand guidelines PDF')).toBeNull()
    cleanup()
    card([file(1)], false)
    expect(screen.getByText('Guide 1.pdf')).toBeInTheDocument()
    expect(screen.queryByRole('button')).toBeNull()
    expect(screen.queryByLabelText('Brand guidelines PDF')).toBeNull()
  })

  it('says so when the list could not be read', () => {
    card(null)
    expect(
      screen.getByText(/could not read your brand guidelines/)
    ).toBeInTheDocument()
  })
})
