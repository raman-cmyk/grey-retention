import {
  act,
  cleanup,
  render,
  screen,
  waitFor,
  within
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi
} from 'vitest'
import {
  installDialogPolyfill,
  pressEscapeOn
} from '@/tests/helpers/dialog-polyfill'
const f = vi.hoisted(() => ({
  preview: vi.fn(),
  import: vi.fn(),
  upload: vi.fn()
}))
vi.mock('./drive-actions', () => ({
  previewDriveImages: f.preview,
  importDriveImages: f.import
}))
vi.mock('./actions', () => ({ importAssets: f.upload }))
import { AddImages } from './add-images'
const files = [
  { id: 'image123456789', name: 'Product.png' },
  { id: 'image987654321', name: 'Lifestyle.png' },
  { id: 'image555555555', name: 'Detail.png' }
]
beforeAll(installDialogPolyfill)
beforeEach(() => {
  vi.clearAllMocks()
  f.preview.mockResolvedValue({ files, limited: false })
  f.import.mockImplementation(async ({ ids }: { ids: string[] }) => ({
    outcomes: files
      .filter((f) => ids.includes(f.id))
      .map((f) => ({ ...f, status: 'stored' }))
  }))
  f.upload.mockResolvedValue({ message: '1 added' })
})
afterEach(cleanup)
async function preview() {
  const user = userEvent.setup()
  render(<AddImages />)
  await user.click(screen.getByRole('button', { name: 'Add images' }))
  await user.type(
    screen.getByLabelText('Google Drive folder link'),
    'https://drive.google.com/drive/folders/folder123456789'
  )
  await user.click(screen.getByRole('button', { name: 'Preview images' }))
  await screen.findByRole('checkbox', { name: 'Product.png' })
  return user
}
describe('Add images', () => {
  it('opens on Drive and exposes multiple upload with the same dialog', async () => {
    const user = userEvent.setup()
    render(<AddImages />)
    await user.click(screen.getByRole('button', { name: 'Add images' }))
    expect(screen.getByRole('dialog', { name: 'Add images' })).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Upload files' }))
    expect(screen.getByLabelText('Choose images or a ZIP')).toHaveAttribute(
      'multiple'
    )
    expect(
      screen.getByRole('button', { name: 'Upload images' })
    ).toBeInTheDocument()
    pressEscapeOn(
      screen.getByRole('dialog', { name: 'Add images' }) as HTMLDialogElement
    )
    expect(screen.queryByRole('dialog', { name: 'Add images' })).toBeNull()
  })
  it('previews, deselects and imports only chosen originals in bounded batches', async () => {
    const user = await preview()
    await user.click(screen.getByRole('checkbox', { name: 'Lifestyle.png' }))
    await user.click(screen.getByRole('button', { name: 'Import 2 images' }))
    await waitFor(() =>
      expect(screen.getByRole('status')).toHaveTextContent('2 added')
    )
    expect(f.import).toHaveBeenCalledWith({
      link: expect.stringContaining('/folders/'),
      ids: [files[0]!.id, files[2]!.id]
    })
    expect(screen.getByRole('checkbox', { name: 'Product.png' })).toBeDisabled()
    // The answer shows a moment before the import itself ends.
    await waitFor(() =>
      expect(
        screen.getByRole('checkbox', { name: 'Lifestyle.png' })
      ).toBeEnabled()
    )
  })
  it('processes larger selections in batches and preserves failed files for retry', async () => {
    const user = await preview()
    f.import
      .mockResolvedValueOnce({
        outcomes: [
          { ...files[0], status: 'stored' },
          { ...files[1], status: 'failed' }
        ]
      })
      .mockResolvedValueOnce({
        outcomes: [{ ...files[2], status: 'duplicate' }]
      })
    await user.click(screen.getByRole('button', { name: 'Import 3 images' }))
    await waitFor(() =>
      expect(screen.getByRole('status')).toHaveTextContent(
        '1 added · 1 already saved · 1 failed'
      )
    )
    expect(f.import).toHaveBeenCalledTimes(2)
    expect(
      screen.getByRole('checkbox', { name: 'Lifestyle.png' })
    ).toBeChecked()
    expect(screen.getByRole('button', { name: 'Import 1 image' })).toBeEnabled()
  })
  it('clears a stale selection when the folder link changes', async () => {
    const user = await preview()
    const link = screen.getByLabelText('Google Drive folder link')
    await waitFor(() => expect(link).toBeEnabled())
    await user.type(link, 'x')
    expect(screen.queryByRole('checkbox')).toBeNull()
    expect(screen.queryByRole('button', { name: /Import \d/ })).toBeNull()
  })
  it('shows an access failure beside the folder field', async () => {
    f.preview.mockResolvedValue({ error: 'Check folder access.' })
    const user = userEvent.setup()
    render(<AddImages />)
    await user.click(screen.getByRole('button', { name: 'Add images' }))
    await user.type(
      screen.getByLabelText('Google Drive folder link'),
      'https://drive.google.com/drive/folders/folder123456789'
    )
    await user.click(screen.getByRole('button', { name: 'Preview images' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Check folder access.'
    )
  })
  it('keeps the dialog and controls stable during an active import', async () => {
    const user = await preview()
    let finish: (value: unknown) => void = () => {}
    f.import.mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = resolve
        })
    )
    await user.click(screen.getByRole('button', { name: 'Import 3 images' }))
    await user.click(
      within(screen.getByRole('dialog', { name: 'Add images' })).getByRole(
        'button',
        { name: 'Close' }
      )
    )
    expect(screen.getByRole('dialog', { name: 'Add images' })).toBeVisible()
    expect(screen.getByLabelText('Google Drive folder link')).toBeDisabled()
    await act(async () => finish({ error: 'Try again.' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Try again.')
  })
})
