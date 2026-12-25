import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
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
})

describe('LibraryGrid', () => {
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
      await screen.findByText(
        'Preview unavailable. Download the original to view it.'
      )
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
