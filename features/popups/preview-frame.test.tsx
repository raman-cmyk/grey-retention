import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { PreviewFrame } from './preview-frame'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})
const send = (frame: HTMLIFrameElement, type: string, step?: string) => {
  window.dispatchEvent(
    new MessageEvent('message', {
      source: frame.contentWindow,
      data: { gros: 'popup', v: 1, type, step }
    })
  )
}

describe('selected popup preview step', () => {
  it('ignores startup steps and sends the selected step when the frame is ready', () => {
    const change = vi.fn()
    render(
      <PreviewFrame
        document="<p>Preview</p>"
        title="Step preview"
        previewStep="success"
        onStepChange={change}
      />
    )
    const frame = screen.getByTitle('Step preview') as HTMLIFrameElement
    const post = vi.spyOn(frame.contentWindow!, 'postMessage')
    send(frame, 'step', 'ask')
    expect(change).not.toHaveBeenCalled()
    send(frame, 'ready')
    expect(post).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'preview_step', step: 'success' }),
      '*'
    )
    send(frame, 'step', 'success')
    expect(change).toHaveBeenCalledWith('success')
  })
  it('resets readiness when the device or source document changes', () => {
    const change = vi.fn()
    const view = render(
      <PreviewFrame
        document="<p>Preview</p>"
        title="Step preview"
        previewStep="success"
        onStepChange={change}
      />
    )
    const frame = () => screen.getByTitle('Step preview') as HTMLIFrameElement
    send(frame(), 'ready')
    fireEvent.click(screen.getByRole('button', { name: 'Mobile', exact: true }))
    send(frame(), 'step', 'ask')
    expect(change).not.toHaveBeenCalled()
    send(frame(), 'ready')
    send(frame(), 'step', 'success')
    expect(change).toHaveBeenCalledWith('success')
    change.mockClear()
    view.rerender(
      <PreviewFrame
        document="<p>Changed</p>"
        title="Step preview"
        previewStep="success"
        onStepChange={change}
      />
    )
    send(frame(), 'step', 'ask')
    expect(change).not.toHaveBeenCalled()
  })
})
