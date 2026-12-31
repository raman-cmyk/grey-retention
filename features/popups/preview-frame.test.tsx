import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { renderToString } from 'react-dom/server'
import {
  PreviewFrame,
  PreviewThumb,
  redrawMs,
  swapLimitMs
} from './preview-frame'

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})
const send = (
  frame: HTMLIFrameElement,
  type: string,
  step?: string,
  more: object = {}
) => {
  fireEvent(
    window,
    new MessageEvent('message', {
      source: frame.contentWindow,
      data: { gros: 'popup', v: 1, type, step, ...more }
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

  it('fills the room with a laptop screen and fits a phone in it', () => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1000)
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(560)
    const props = { document: '<p>Preview</p>', title: 'Fitted preview' }
    const view = render(<PreviewFrame {...props} fill device="desktop" />)
    const frame = screen.getByTitle('Fitted preview')
    const screenBox = () =>
      screen.getByTitle('Fitted preview').parentElement!.parentElement!
    expect(screenBox().style.height).toBe('560px')
    expect(Number.parseFloat(screenBox().style.width)).toBeCloseTo(1000, 0)
    // The page has its own switch: none is drawn here.
    expect(screen.queryByRole('group')).not.toBeInTheDocument()
    view.rerender(<PreviewFrame {...props} fill device="mobile" />)
    expect(screenBox().style.height).toBe('560px')
    expect(Number.parseFloat(screenBox().style.width)).toBeCloseTo(315, 0)
    // The same popup goes on: nothing is loaded again.
    expect(screen.getByTitle('Fitted preview')).toBe(frame)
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
})

describe('an edit in the preview', () => {
  const type = (
    view: ReturnType<typeof render>,
    props: Parameters<typeof PreviewFrame>[0]
  ) => {
    vi.useFakeTimers()
    view.rerender(<PreviewFrame {...props} document="<p>Changed</p>" />)
    act(() => vi.advanceTimersByTime(redrawMs))
    return screen.getByTitle(`${props.title} (loading)`) as HTMLIFrameElement
  }
  const props = { document: '<p>Preview</p>', title: 'Edited preview' }

  it('loads out of sight and takes over on the same page and question', () => {
    const change = vi.fn()
    const all = { ...props, previewStep: 'ask' as const, onStepChange: change }
    const view = render(<PreviewFrame {...all} />)
    const first = screen.getByTitle('Edited preview') as HTMLIFrameElement
    send(first, 'ready')
    send(first, 'step', 'ask')
    send(first, 'question', undefined, { question: 2 })
    change.mockClear()

    const second = type(view, all)
    expect(second).toHaveAttribute('inert')
    expect(second).toHaveAttribute('sandbox', 'allow-scripts')
    expect(screen.getByTitle('Edited preview')).toBe(first)
    const post = vi.spyOn(second.contentWindow!, 'postMessage')
    send(second, 'step', 'ask')
    send(second, 'ready')
    expect(post).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'preview_step',
        step: 'ask',
        question: 2
      }),
      '*'
    )
    fireEvent.load(second)
    // Not on the page yet: the old one stays.
    expect(screen.getByTitle('Edited preview')).toBe(first)
    send(second, 'step', 'ask')
    expect(screen.getByTitle('Edited preview')).toBe(second)
    expect(second).not.toHaveAttribute('inert')
    expect(first.isConnected).toBe(false)
    expect(change).not.toHaveBeenCalled()
  })

  it('never waits for ever for a document that says nothing', () => {
    const view = render(<PreviewFrame {...props} />)
    const second = type(view, props)
    act(() => vi.advanceTimersByTime(swapLimitMs))
    expect(screen.getByTitle('Edited preview')).toBe(second)
  })

  it('gets a new game when the shopper already played it', () => {
    vi.useFakeTimers()
    const view = render(<PreviewFrame {...props} previewStep="game" />)
    const first = screen.getByTitle('Edited preview') as HTMLIFrameElement
    send(first, 'step', 'game')
    send(first, 'ready')
    send(first, 'step', 'game')
    send(first, 'step', 'signup')
    view.rerender(<PreviewFrame {...props} previewStep="signup" />)
    view.rerender(<PreviewFrame {...props} previewStep="game" />)
    expect(screen.getByTitle('Edited preview (loading)')).toBeInTheDocument()
  })

  it('tells what was clicked, and only what it knows', () => {
    const edit = vi.fn()
    render(<PreviewFrame {...props} onEdit={edit} />)
    const frame = screen.getByTitle('Edited preview') as HTMLIFrameElement
    send(frame, 'edit', undefined, { slot: 'heading' })
    expect(edit).toHaveBeenCalledWith('heading', 0)
    send(frame, 'edit', undefined, { slot: 'constructor' })
    expect(edit).toHaveBeenCalledTimes(1)
  })

  it('opens again where it was closed, and from the start after the end', () => {
    const change = vi.fn()
    const all = { ...props, onStepChange: change }
    const view = render(<PreviewFrame {...all} previewStep="signup" />)
    const first = screen.getByTitle('Edited preview') as HTMLIFrameElement
    send(first, 'ready')
    send(first, 'close')
    expect(first).toHaveAttribute('inert')
    fireEvent.click(screen.getByRole('button', { name: 'Open it again' }))
    expect(screen.getByTitle('Edited preview')).toBe(first)
    expect(first).not.toHaveAttribute('inert')

    view.rerender(<PreviewFrame {...all} previewStep="success" />)
    send(first, 'close')
    fireEvent.click(screen.getByRole('button', { name: 'Open it again' }))
    const again = screen.getByTitle('Edited preview') as HTMLIFrameElement
    expect(again).not.toBe(first)
    send(again, 'step', 'ask')
    send(again, 'ready')
    expect(change).toHaveBeenLastCalledWith('ask')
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
