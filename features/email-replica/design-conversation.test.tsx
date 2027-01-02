import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DesignConversation } from './design-conversation'

const suggest = vi.fn(async () => ({
  draftRevision: { reply: 'Here is a shorter title.', changes: [], next: null }
}))

function chat(state: { editable: boolean; building: boolean }) {
  return (
    <DesignConversation
      id="design-1"
      revision={1}
      busy={false}
      suggest={suggest}
      apply={async () => true}
      addSection={() => {}}
      {...state}
    />
  )
}
const write = (text: string) => {
  fireEvent.change(
    screen.getByRole('textbox', { name: 'Tell GROS what to change' }),
    { target: { value: text } }
  )
  fireEvent.click(screen.getByRole('button', { name: 'Send to GROS' }))
}

describe('the chat beside a design', () => {
  afterEach(cleanup)
  beforeEach(() => {
    sessionStorage.clear()
    suggest.mockClear()
  })

  it('keeps what he asks while the email is built, and asks it once when it is ready', async () => {
    const { rerender } = render(chat({ editable: false, building: true }))
    write('Make the title shorter')
    write('And use a green button')
    expect(suggest).not.toHaveBeenCalled()
    expect(
      screen.getAllByText('Noted. I’ll do it when the email is ready.')
    ).toHaveLength(2)

    rerender(chat({ editable: true, building: false }))
    expect(await screen.findByText('Here is a shorter title.')).toBeVisible()
    expect(suggest).toHaveBeenCalledOnce()
    expect(suggest).toHaveBeenCalledWith(
      'Make the title shorter\nAnd use a green button',
      expect.any(Array)
    )
  })

  it('remembers the request when the window is closed in between', async () => {
    const first = render(chat({ editable: false, building: true }))
    write('Make the title shorter')
    first.unmount()
    render(chat({ editable: true, building: false }))
    expect(await screen.findByText('Here is a shorter title.')).toBeVisible()
    expect(suggest).toHaveBeenCalledOnce()
  })

  it('does not promise more than one request can hold', () => {
    render(chat({ editable: false, building: true }))
    write('a'.repeat(390))
    write('b'.repeat(20))
    expect(
      screen.getByRole('textbox', { name: 'Tell GROS what to change' })
    ).toHaveValue('b'.repeat(20))
  })

  it('takes no request when the email can no longer change', async () => {
    render(chat({ editable: false, building: false }))
    write('Make the title shorter')
    await act(async () => {})
    expect(suggest).not.toHaveBeenCalled()
    expect(
      screen.getByText('This email can’t be edited right now.')
    ).toBeVisible()
  })
})
