import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Composer } from './composer'
afterEach(cleanup)
describe('simple attachment composer', () => {
  it('accepts pasted and dropped images without changing ordinary text keyboard behavior', () => {
    const onFiles = vi.fn(),
      onSend = vi.fn(),
      image = new File(['picture'], 'image.png', { type: 'image/png' })
    render(
      <Composer
        question="Inspect this"
        onQuestion={() => {}}
        onSend={onSend}
        working={false}
        files={[]}
        onFiles={onFiles}
        onRemove={() => {}}
        onRetry={() => {}}
      />
    )
    fireEvent.paste(screen.getByLabelText('Your question'), {
      clipboardData: { files: [image] }
    })
    expect(onFiles).toHaveBeenCalledWith([image])
    fireEvent.drop(screen.getByRole('form', { name: 'Message GROS' }), {
      dataTransfer: { files: [image] }
    })
    expect(onFiles).toHaveBeenCalledTimes(2)
    fireEvent.keyDown(screen.getByLabelText('Your question'), {
      key: 'Enter',
      shiftKey: true
    })
    expect(onSend).not.toHaveBeenCalled()
    fireEvent.keyDown(screen.getByLabelText('Your question'), { key: 'Enter' })
    expect(onSend).toHaveBeenCalledOnce()
  })
  it('waits for an upload before allowing a file-only message and keeps its remove control', () => {
    const remove = vi.fn(),
      file = new File(['a\n1'], 'rows.csv', { type: 'text/csv' })
    const props = {
      question: '',
      onQuestion: () => {},
      onSend: () => {},
      working: false,
      onFiles: () => {},
      onRemove: remove,
      onRetry: () => {}
    }
    const { rerender } = render(
      <Composer
        {...props}
        files={[
          {
            local: 'one',
            name: file.name,
            mediaType: file.type,
            bytes: file.size,
            file,
            uploading: true
          }
        ]}
      />
    )
    expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled()
    rerender(
      <Composer
        {...props}
        files={[
          {
            local: 'one',
            name: file.name,
            mediaType: file.type,
            bytes: file.size,
            file,
            uploading: false,
            id: 'saved'
          }
        ]}
      />
    )
    expect(screen.getByRole('button', { name: 'Send' })).toBeEnabled()
    fireEvent.click(screen.getByRole('button', { name: 'Remove rows.csv' }))
    expect(remove).toHaveBeenCalledWith('one')
  })
})
