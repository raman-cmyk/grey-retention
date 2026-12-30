import {
  cleanup,
  fireEvent,
  render,
  screen,
  within
} from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('./flow-template-actions', () => ({
  saveFlowTemplate: vi.fn(async () => ({})),
  resetFlowTemplate: vi.fn(async () => ({})),
  moveFlowTemplate: vi.fn(async () => ({}))
}))
import {
  originalCards,
  templateLibrary
} from '@/features/journey/template-library'
import { FlowTemplateEditor } from './flow-template-editor'
import { FlowTemplatesScreen } from './flow-templates-screen'

afterEach(cleanup)
const library = templateLibrary([
  {
    key: 'cart',
    revision: 2,
    card: { ...originalCards.get('cart')!, hidden: true }
  }
])
const cart = library.find((t) => t.key === 'cart')!

describe('the flow templates admin (FLOW-TEMPLATES-001)', () => {
  it('lists every template, says which are hidden, and opens each one', () => {
    render(<FlowTemplatesScreen library={library} isSuper />)
    expect(screen.getAllByRole('link', { name: /^Edit / })).toHaveLength(29)
    expect(
      screen.getByRole('link', { name: `Edit ${cart.card.name}` })
    ).toHaveAttribute('href', '/admin/flow-templates/cart')
    expect(screen.getAllByText(/Hidden from stores/)).toHaveLength(1)
    expect(screen.getByRole('link', { name: 'New template' })).toBeVisible()
  })

  it('lets a plain admin only look', () => {
    render(<FlowTemplatesScreen library={library} isSuper={false} />)
    expect(screen.queryByRole('link', { name: 'New template' })).toBeNull()
    expect(screen.queryByRole('button', { name: /^Move/ })).toBeNull()
    cleanup()
    render(<FlowTemplateEditor template={cart} isSuper={false} />)
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('shows each change while the admin types', () => {
    const { container } = render(<FlowTemplateEditor template={cart} isSuper />)
    const first = within(screen.getByRole('region', { name: 'Message 1' }))
    fireEvent.change(first.getByLabelText('Headline'), {
      target: { value: 'Your pick is waiting' }
    })
    expect(first.getByText('Your pick is waiting')).toBeInTheDocument()
    // A new message goes out after the last one, and stays until removed.
    fireEvent.click(screen.getByRole('button', { name: 'Add a text' }))
    expect(screen.getByRole('region', { name: 'Message 3' })).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Remove message 1' }))
    expect(screen.queryByRole('region', { name: 'Message 3' })).toBeNull()
    const saved = JSON.parse(
      container.querySelector<HTMLInputElement>('input[name="card"]')!.value
    )
    expect(saved.messages.map((m: { channel: string }) => m.channel)).toEqual([
      'email',
      'text'
    ])
    expect(
      screen.getByRole('button', { name: 'Back to the original' })
    ).toBeVisible()
  })
})
