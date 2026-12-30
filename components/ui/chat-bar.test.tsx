import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ChatBar } from './chat-bar'
import { ChatSplit } from './chat-split'

afterEach(cleanup)

describe('ChatBar', () => {
  const bar = (props: Partial<Parameters<typeof ChatBar>[0]> = {}) => {
    const onSend = vi.fn()
    render(
      <ChatBar
        label="Your words"
        value="Hello"
        onChange={() => {}}
        onSend={onSend}
        {...props}
      />
    )
    return { onSend, box: screen.getByLabelText('Your words') }
  }

  it('sends with Enter and the button, never with Shift+Enter', () => {
    const { onSend, box } = bar()
    fireEvent.keyDown(box, { key: 'Enter', shiftKey: true })
    expect(onSend).not.toHaveBeenCalled()
    fireEvent.keyDown(box, { key: 'Enter' })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    expect(onSend).toHaveBeenCalledTimes(2)
  })

  it('does not send the Enter that ends a Japanese word', () => {
    const { onSend, box } = bar()
    fireEvent.keyDown(box, { key: 'Enter', isComposing: true })
    fireEvent.keyDown(box, { key: 'Enter', keyCode: 229 })
    expect(onSend).not.toHaveBeenCalled()
  })

  it('lets him type while nothing can be sent yet', () => {
    const { onSend, box } = bar({ canSend: false })
    expect(box).toBeEnabled()
    fireEvent.keyDown(box, { key: 'Enter' })
    fireEvent.submit(screen.getByRole('form', { name: 'Message GROS' }))
    expect(onSend).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled()
  })
})

it('keeps the chat and its text when a panel opens beside it', () => {
  const chat = <input aria-label="Draft" />
  const { rerender } = render(<ChatSplit panelLabel="Your plan" chat={chat} />)
  const draft = screen.getByLabelText('Draft')
  fireEvent.change(draft, { target: { value: 'half a sentence' } })
  rerender(
    <ChatSplit panelLabel="Your plan" chat={chat} panel={<p>The plan</p>} />
  )
  expect(screen.getByRole('region', { name: 'Your plan' })).toHaveTextContent(
    'The plan'
  )
  expect(screen.getByLabelText('Draft')).toBe(draft)
  expect(draft).toHaveValue('half a sentence')
})
