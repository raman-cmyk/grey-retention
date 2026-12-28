import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('./sequence-card-actions', () => ({
  saveSequenceCard: vi.fn(async () => ({})),
  resetSequenceCard: vi.fn(async () => ({})),
  setFirstSequenceCards: vi.fn(async () => ({}))
}))
import {
  originalCards,
  originalFirstCards,
  sequenceCards
} from '@/features/campaign-workspace/sequence-cards'
import { SequenceCardEditor } from './sequence-card-editor'
import { SequenceCardsScreen } from './sequence-cards-screen'

afterEach(cleanup)
const cards = sequenceCards([
  {
    id: 'giveaway',
    revision: 2,
    card: { ...originalCards.giveaway, hidden: true }
  }
])
const giveaway = cards.find((c) => c.id === 'giveaway')!

describe('the sequence cards admin (SEQ-CARDS)', () => {
  it('lists every card, says which are hidden, and opens each one', () => {
    render(
      <SequenceCardsScreen cards={cards} first={originalFirstCards} isSuper />
    )
    expect(screen.getAllByRole('link', { name: /^Edit / })).toHaveLength(34)
    expect(screen.getByRole('link', { name: 'Edit Restock' })).toHaveAttribute(
      'href',
      '/admin/sequences/restock'
    )
    expect(screen.getAllByText('Hidden from stores')).toHaveLength(1)
    expect(screen.getByText('Change the first four')).toBeInTheDocument()
  })

  it('shows each change on the card while the admin types', () => {
    const { container } = render(
      <SequenceCardEditor card={giveaway} sequence="Giveaway" isSuper />
    )
    const shown = container.querySelector('.sequence-card')!
    fireEvent.change(screen.getByLabelText('Name'), {
      target: { value: 'Win a prize' }
    })
    fireEvent.change(screen.getByLabelText('Card color'), {
      target: { value: 'forest' }
    })
    fireEvent.change(screen.getByLabelText('Text message (empty shows none)'), {
      target: { value: '' }
    })
    expect(shown).toHaveTextContent('Win a prize')
    expect(shown).toHaveAttribute('data-theme', 'forest')
    expect(shown.querySelector('.sequence-card-text')).toBeNull()
    expect(
      screen.getByRole('button', { name: 'Back to the original' })
    ).toBeInTheDocument()
  })

  it('keeps both chosen pictures through layout changes and refuses large ones', () => {
    let made = 0
    const revoke = vi.fn()
    vi.stubGlobal(
      'URL',
      Object.assign(URL, {
        createObjectURL: () => `blob:${++made}`,
        revokeObjectURL: revoke
      })
    )
    const { container } = render(
      <SequenceCardEditor card={giveaway} sequence="Giveaway" isSuper />
    )
    const [front, back] = [
      ...container.querySelectorAll<HTMLInputElement>('input[type=file]')
    ]
    const file = (size: number) => {
      const f = new File(['x'], 'a.png', { type: 'image/png' })
      Object.defineProperty(f, 'size', { value: size })
      return f
    }
    fireEvent.change(front!, { target: { files: [file(1_000_000)] } })
    fireEvent.change(back!, { target: { files: [file(1_000_000)] } })
    const layout = screen.getAllByLabelText('Layout')[0]!
    fireEvent.change(layout, { target: { value: 'letter' } })
    fireEvent.change(layout, { target: { value: 'photo' } })
    expect(revoke).not.toHaveBeenCalled()
    expect(front).toBeInTheDocument()
    const photo = () =>
      container.querySelector<HTMLElement>('.is-front .sequence-mail-photo')!
        .style.backgroundImage
    expect(photo()).toContain('blob:1')
    fireEvent.change(back!, { target: { files: [file(3_500_000)] } })
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Choose pictures under 4 MB in total.'
    )
  })

  it('gives a plain admin nothing to change', () => {
    render(
      <>
        <SequenceCardsScreen
          cards={cards}
          first={originalFirstCards}
          isSuper={false}
        />
        <SequenceCardEditor
          card={giveaway}
          sequence="Giveaway"
          isSuper={false}
        />
      </>
    )
    expect(screen.queryByText('Change the first four')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull()
    expect(
      screen.getByText('Only a super admin can change this card.')
    ).toBeInTheDocument()
  })
})
