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
afterEach(cleanup)

describe('LibraryGrid', () => {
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
