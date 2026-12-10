import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { renderToString } from 'react-dom/server'
import { PreviewFrame, PreviewThumb } from './preview-frame'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})
const send = (frame: HTMLIFrameElement, type: string, step?: string) => {
  fireEvent(
    window,
    new MessageEvent('message', {
      source: frame.contentWindow,
      data: { gros: 'popup', v: 1, type, step }
    })
  )
}

describe('selected popup preview step', () => {
  it('recovers readiness missed before hydration and follows visitor steps without replaying or replacing the preview', () => {
    function Editor() {
      const [step, setStep] = useState('game')
      const [renders, setRenders] = useState(0)
      return (
        <>
          <PreviewFrame
            document="<p>Visitor preview</p>"
            title="Visitor preview"
            previewStep={step as 'game' | 'signup' | 'success'}
            onStepChange={(next) => setStep(next)}
          />
          <output aria-label="Selected visitor step">{step}</output>
          <button onClick={() => setRenders(renders + 1)}>
            Refresh controls
          </button>
        </>
      )
    }
    const container = window.document.createElement('div')
    container.innerHTML = renderToString(<Editor />)
    window.document.body.append(container)
    const frame = screen.getByTitle('Visitor preview') as HTMLIFrameElement
    const document = frame.contentDocument!
    document.body.innerHTML = '<input aria-label="Visitor email">'
    const input = document.querySelector('input')!
    input.value = 'visitor@example.com'
    // The iframe finished its startup before the parent page hydrated. Its
    // runtime will repeat ready only when the newly attached listener asks.
    send(frame, 'ready')
    const post = vi
      .spyOn(frame.contentWindow!, 'postMessage')
      .mockImplementation((message: unknown) => {
        if (
          message &&
          typeof message === 'object' &&
          'type' in message &&
          message.type === 'preview_ready'
        )
          send(frame, 'ready')
      })
    const source = frame.srcdoc
    render(<Editor />, { container, hydrate: true })
    expect(post).toHaveBeenCalledWith(
      { gros: 'popup', v: 1, type: 'preview_ready' },
      '*'
    )
    expect(post).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'preview_step', step: 'game' }),
      '*'
    )
    post.mockClear()

    fireEvent(
      window,
      new MessageEvent('message', {
        source: window,
        data: { gros: 'popup', v: 1, type: 'step', step: 'success' }
      })
    )
    expect(screen.getByLabelText('Selected visitor step')).toHaveTextContent(
      'game'
    )
    send(frame, 'step', 'game')
    send(frame, 'step', 'signup')
    expect(screen.getByLabelText('Selected visitor step')).toHaveTextContent(
      'signup'
    )
    expect(screen.getByText('Showing: signup')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Refresh controls' }))
    send(frame, 'step', 'success')
    expect(screen.getByLabelText('Selected visitor step')).toHaveTextContent(
      'success'
    )
    expect(screen.getByText('Showing: success')).toBeInTheDocument()
    expect(screen.getByTitle('Visitor preview')).toBe(frame)
    expect(frame.srcdoc).toBe(source)
    expect(frame.contentDocument).toBe(document)
    expect(document.querySelector('input')).toBe(input)
    expect(input.value).toBe('visitor@example.com')
    expect(post).not.toHaveBeenCalled()
  })

  it('still sends explicit tab selections and updated codes after natural navigation', () => {
    const change = vi.fn()
    const props = {
      document: '<p>Preview</p>',
      title: 'Step preview',
      code: 'WELCOME10',
      onStepChange: change
    }
    const view = render(<PreviewFrame {...props} previewStep="signup" />)
    const frame = screen.getByTitle('Step preview') as HTMLIFrameElement
    const post = vi.spyOn(frame.contentWindow!, 'postMessage')
    send(frame, 'ready')
    send(frame, 'step', 'signup')
    post.mockClear()
    view.rerender(<PreviewFrame {...props} previewStep="success" />)
    expect(post).toHaveBeenLastCalledWith(
      expect.objectContaining({
        type: 'preview_step',
        step: 'success',
        code: 'WELCOME10'
      }),
      '*'
    )
    send(frame, 'step', 'success')
    view.rerender(
      <PreviewFrame {...props} previewStep="success" code="WELCOME15" />
    )
    expect(post).toHaveBeenLastCalledWith(
      expect.objectContaining({
        type: 'preview_step',
        step: 'success',
        code: 'WELCOME15'
      }),
      '*'
    )
  })

  it('fits the complete desktop and mobile frame within the studio height', () => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(600)
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(240)
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        disconnect() {}
      }
    )
    render(
      <PreviewFrame document="<p>Preview</p>" title="Fitted preview" fit fill />
    )
    const bounds = () =>
      screen.getByTitle('Fitted preview').parentElement!.parentElement!
    expect(bounds().style.height).toBe('240px')
    expect(bounds().style.width).toBe('360px')
    fireEvent.click(screen.getByRole('button', { name: 'Mobile' }))
    expect(bounds().style.height).toBe('240px')
    expect(bounds().style.width).toBe('125px')
  })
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
    fireEvent.click(screen.getByRole('button', { name: 'Mobile' }))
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

describe('complete popup thumbnails', () => {
  it.each([180, 420, 800])(
    'keeps a full desktop viewport at a card width of %ipx',
    (width) => {
      vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(
        width
      )
      vi.stubGlobal(
        'ResizeObserver',
        class {
          observe() {}
          disconnect() {}
        }
      )
      render(
        <PreviewThumb
          document="<p>Complete popup</p>"
          title="Complete thumbnail"
          height={300}
          viewportHeight={900}
        />
      )
      const frame = screen.getByTitle('Complete thumbnail') as HTMLIFrameElement
      const frameWidth = Number.parseFloat(frame.style.width)
      const frameHeight = Number.parseFloat(frame.style.height)
      const scale = Number(/scale\(([^)]+)\)/.exec(frame.style.transform)![1])
      expect(frameWidth).toBeGreaterThanOrEqual(900)
      expect(frameHeight).toBeGreaterThanOrEqual(900)
      expect(frameWidth * scale).toBeCloseTo(width)
      expect(frameHeight * scale).toBeCloseTo(300)
      expect(frame).toHaveAttribute('sandbox', 'allow-scripts')
    }
  )
})
