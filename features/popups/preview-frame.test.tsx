import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { PreviewFrame, PreviewThumb } from './preview-frame'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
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
