import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

const undo = vi.hoisted(() => vi.fn())
vi.mock('./actions', () => ({ undoBrandChange: undo }))
import { FreshAfterUndo, UndoButton } from './button'
import type { Undoable } from './undoable'

afterEach(cleanup)
const change = (id: string): Undoable => ({
  id,
  part: 'colors',
  target: '',
  label: null
})
function Editor() {
  const [said, say] = useState('')
  return <button onClick={() => say('Colors saved.')}>{said || 'Save'}</button>
}
const row = (c: Undoable | null) => (
  <>
    <FreshAfterUndo change={c}>
      <Editor />
    </FreshAfterUndo>
    <UndoButton change={c} of="colors" />
  </>
)

describe('UndoButton (UI-BRAND-12)', () => {
  it('says it is undone after it has gone, and the editor forgets “saved”', async () => {
    undo.mockResolvedValue({ message: 'Undone.' })
    const page = render(row(null))
    await userEvent.click(screen.getByText('Save'))
    page.rerender(row(change('9')))
    expect(screen.getByText('Colors saved.')).toBeVisible()
    await userEvent.click(screen.getByRole('button', { name: 'Undo: colors' }))
    expect(undo.mock.calls[0]![1].get('change')).toBe('9')
    page.rerender(row(change('7')))
    expect(screen.getByText('Undone.')).toBeVisible()
    expect(screen.queryByText('Colors saved.')).toBeNull()
    page.rerender(row(null))
    expect(screen.getByText('Undone.')).toBeVisible()
    // He changes the part again: the old answer goes.
    page.rerender(row(change('12')))
    expect(screen.queryByText('Undone.')).toBeNull()
  })
})
