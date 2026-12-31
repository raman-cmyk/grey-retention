import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
  waitFor
} from '@testing-library/react'
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi
} from 'vitest'
import { EmailThumb } from './email-picture'
import { LibraryGrid, type LibraryCard } from './library-grid'

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh() {} }) }))

const card = (patch: Partial<LibraryCard>): LibraryCard => ({
  id: '00000000-0000-4000-8000-000000000001',
  title: 'The night before',
  file: 'night-before.png',
  meta: 'Sample Brand · sale · Halloween sale',
  thumb: '/preview.jpg',
  htmlPreview: null,
  download: '/download',
  figma: null,
  status: null,
  canRetry: false,
  summary: 'A Halloween sale with a bedtime routine.',
  useWhen: ['a skincare brand runs a seasonal sale'],
  keywords: ['halloween', 'routine'],
  matches: ['niche'],
  facts: [{ label: 'Offer', value: '15% off' }],
  ...patch
})

const intersections: IntersectionObserverCallback[] = []

beforeEach(() => {
  intersections.length = 0
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(callback: IntersectionObserverCallback) {
        intersections.push(callback)
      }
      observe() {}
      disconnect() {}
    }
  )
})

const showThumbnail = async (index = 0) =>
  act(async () => {
    intersections[index]!(
      [{ isIntersecting: true } as IntersectionObserverEntry],
      {} as IntersectionObserver
    )
  })

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true
  }
  HTMLDialogElement.prototype.close = function () {
    this.open = false
  }
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('LibraryGrid', () => {
  it('confirms deletion, removes the card, and restores it through Undo', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({ deletedAt: '2026-12-26T05:00:00.000Z' })
      )
      .mockResolvedValueOnce(Response.json({ deletedAt: null }))
    vi.stubGlobal('fetch', fetch)
    render(<LibraryGrid canDelete cards={[card({})]} />)
    fireEvent.click(
      screen.getByRole('button', { name: 'Delete The night before' })
    )
    expect(screen.getByRole('alertdialog', { name: 'Delete email?' }))
    expect(fetch).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Delete email' }))
    const undo = await screen.findByRole('button', { name: 'Undo' })
    expect(
      screen.queryByRole('button', { name: /The night before/ })
    ).toBeNull()
    expect(JSON.parse(fetch.mock.calls[0]![1].body)).toEqual({
      action: 'delete',
      id: card({}).id
    })
    fireEvent.click(undo)
    expect(
      await screen.findByRole('button', { name: 'Delete The night before' })
    )
    expect(JSON.parse(fetch.mock.calls[1]![1].body)).toMatchObject({
      action: 'restore',
      deletedAt: '2026-12-26T05:00:00.000Z'
    })
  })

  it('cancels deletion without changing the library', () => {
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    render(<LibraryGrid canDelete cards={[card({})]} />)
    fireEvent.click(
      screen.getByRole('button', { name: 'Delete The night before' })
    )
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(fetch).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Delete The night before' }))
  })

  it('keeps Undo available when a refresh returns an empty last page', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({ deletedAt: '2026-12-26T05:00:00.000Z' })
      )
      .mockResolvedValueOnce(Response.json({ deletedAt: null }))
    vi.stubGlobal('fetch', fetch)
    const view = render(<LibraryGrid canDelete cards={[card({})]} />)
    fireEvent.click(
      screen.getByRole('button', { name: 'Delete The night before' })
    )
    fireEvent.click(screen.getByRole('button', { name: 'Delete email' }))
    await screen.findByRole('button', { name: 'Undo' })
    view.rerender(<LibraryGrid canDelete cards={[]} />)
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull()
    )
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(JSON.parse(fetch.mock.calls[1]![1].body).action).toBe('restore')
  })

  it('keeps the email when deletion fails and shows the server error', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({ error: 'Could not delete email.' }, { status: 503 })
      )
    )
    render(<LibraryGrid canDelete cards={[card({})]} />)
    fireEvent.click(
      screen.getByRole('button', { name: 'Delete The night before' })
    )
    fireEvent.click(screen.getByRole('button', { name: 'Delete email' }))
    expect(await screen.findByText('Could not delete email.'))
    expect(document.querySelector('li'))
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull()
  })

  it('shows deletion inside the full viewer only when authorized', () => {
    const view = render(<LibraryGrid cards={[card({})]} />)
    expect(
      screen.queryByRole('button', { name: 'Delete The night before' })
    ).toBeNull()
    view.rerender(<LibraryGrid canDelete cards={[card({})]} />)
    fireEvent.click(screen.getByRole('button', { name: /^The night before/ }))
    fireEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', {
        name: 'Delete'
      })
    )
    expect(screen.getByRole('alertdialog', { name: 'Delete email?' }))
  })
  it('shows the email design on its card before opening the full viewer', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ html: '<h1>Original design</h1>' }))
    )
    render(
      <LibraryGrid cards={[card({ thumb: null, htmlPreview: '/source' })]} />
    )
    await showThumbnail()
    const thumbnail = await screen.findByTitle(
      'Card preview of The night before'
    )
    expect(thumbnail.getAttribute('srcdoc')).toBe('<h1>Original design</h1>')
    expect(thumbnail.getAttribute('sandbox')).toBe('')
    expect(thumbnail.getAttribute('referrerpolicy')).toBe('no-referrer')
    expect(thumbnail.getAttribute('tabindex')).toBe('-1')
    expect(thumbnail.getAttribute('aria-hidden')).toBe('true')
    expect(thumbnail.className).toContain('pointer-events-none')
    expect(screen.queryByRole('dialog')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /The night before/ }))
    expect(await screen.findByTitle('Preview of The night before'))
  })

  it('does not fetch offscreen HTML until that card approaches the viewport', async () => {
    const fetch = vi.fn(async () => Response.json({ html: '<p>Email</p>' }))
    vi.stubGlobal('fetch', fetch)
    render(
      <LibraryGrid
        cards={[
          card({ htmlPreview: '/first' }),
          card({ id: 'second', title: 'Second', htmlPreview: '/second' })
        ]}
      />
    )
    expect(fetch).not.toHaveBeenCalled()
    await showThumbnail()
    expect(await screen.findByTitle('Card preview of The night before'))
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(fetch).toHaveBeenCalledWith(
      '/first',
      expect.objectContaining({ cache: 'no-store' })
    )
    expect(screen.queryByTitle('Card preview of Second')).toBeNull()
    await showThumbnail(1)
    expect(await screen.findByTitle('Card preview of Second'))
  })

  it('scales the desktop email to the card width and updates after resizing', async () => {
    const width = vi
      .spyOn(HTMLElement.prototype, 'clientWidth', 'get')
      .mockReturnValue(198)
    let resize!: () => void
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: () => void) {
          resize = callback
        }
        observe() {}
        disconnect() {}
      }
    )
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ html: '<p>Email</p>' }))
    )
    render(<LibraryGrid cards={[card({ htmlPreview: '/source' })]} />)
    await showThumbnail()
    const thumbnail = await screen.findByTitle(
      'Card preview of The night before'
    )
    expect(thumbnail.style.transform).toBe('scale(0.3)')
    expect(thumbnail.getAttribute('width')).toBe('660')
    expect(thumbnail.getAttribute('height')).toBe('1980')
    width.mockReturnValue(330)
    act(() => resize())
    expect(thumbnail.style.transform).toBe('scale(0.5)')
  })

  it('draws a whole email low first, so a short one leaves no white space (EMAIL-TALL-001)', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ html: '<p>Email</p>' }))
    )
    render(<EmailThumb card={card({ htmlPreview: '/source' })} eager whole />)
    await showThumbnail()
    const frame = await screen.findByTitle('Card preview of The night before')
    expect(frame.getAttribute('height')).toBe('800')
  })

  it('keeps the image fallback and card usable when HTML cannot load', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(null, { status: 404 }))
    )
    render(<LibraryGrid cards={[card({ htmlPreview: '/missing' })]} />)
    await showThumbnail()
    expect(screen.queryByTitle('Card preview of The night before')).toBeNull()
    expect(document.querySelector('img')?.getAttribute('src')).toBe(
      '/preview.jpg'
    )
    expect(
      screen.getByRole('button', { name: /The night before/ }).isConnected
    ).toBe(true)
  })

  it('opens HTML uploads without a screenshot in an isolated preview', async () => {
    const fetch = vi.fn(async () =>
      Response.json({ html: '<p>Full email</p>' })
    )
    vi.stubGlobal('fetch', fetch)
    render(
      <LibraryGrid
        cards={[card({ thumb: null, htmlPreview: '/source&view=html' })]}
      />
    )
    expect(fetch).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: /The night before/ }))
    const preview = await screen.findByTitle('Preview of The night before')
    expect(preview.getAttribute('srcdoc')).toBe('<p>Full email</p>')
    expect(preview.getAttribute('sandbox')).toBe('')
    expect(preview.getAttribute('referrerpolicy')).toBe('no-referrer')
  })

  it('previews the whole HTML instead of a single embedded-image thumbnail', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ html: '<p>Full email</p>' }))
    )
    render(<LibraryGrid cards={[card({ htmlPreview: '/source&view=html' })]} />)
    fireEvent.click(screen.getByRole('button', { name: /The night before/ }))
    expect(await screen.findByTitle('Preview of The night before'))
    expect(screen.queryByAltText('Preview of The night before')).toBeNull()
  })

  it('offers the original download when the preview cannot load', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(null, { status: 404 }))
    )
    render(
      <LibraryGrid cards={[card({ thumb: null, htmlPreview: '/missing' })]} />
    )
    fireEvent.click(screen.getByRole('button', { name: /The night before/ }))
    expect(
      await screen.findByText('This email could not be shown. Reload the page.')
    )
    expect(screen.getByRole('link', { name: 'Download' }))
  })

  it('does not show an older email when its delayed request finishes after Next', async () => {
    let finishFirst!: (response: Response) => void
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockImplementationOnce(
          () =>
            new Promise<Response>((resolve) => {
              finishFirst = resolve
            })
        )
        .mockImplementationOnce(async () =>
          Response.json({ html: '<p>Second email</p>' })
        )
    )
    render(
      <LibraryGrid
        cards={[
          card({ htmlPreview: '/first' }),
          card({ id: 'second', title: 'Second email', htmlPreview: '/second' })
        ]}
      />
    )
    fireEvent.click(screen.getByRole('button', { name: /The night before/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Next email' }))
    const preview = await screen.findByTitle('Preview of Second email')
    finishFirst(Response.json({ html: '<p>First email</p>' }))
    expect(preview.getAttribute('srcdoc')).toBe('<p>Second email</p>')
  })
  it('shows each email as a short card and opens its details', () => {
    render(<LibraryGrid cards={[card({})]} />)
    expect(screen.getByText('Sample Brand · sale · Halloween sale'))
    expect(screen.queryByText('A Halloween sale with a bedtime routine.')).toBe(
      null
    )
    fireEvent.click(screen.getByRole('button', { name: /The night before/ }))
    expect(screen.getByText('A Halloween sale with a bedtime routine.'))
    expect(screen.getByText('15% off'))
    expect(screen.getByRole('link', { name: 'Download' }))
  })

  it('shows the status and a retry for an email that could not be labelled', () => {
    render(
      <LibraryGrid
        cards={[
          card({
            title: 'broken.pdf',
            meta: '',
            status: 'This image could not be read.',
            canRetry: true,
            summary: null,
            facts: []
          })
        ]}
      />
    )
    expect(screen.getByText('This image could not be read.'))
    expect(screen.getByRole('button', { name: 'Retry' }))
  })
})
