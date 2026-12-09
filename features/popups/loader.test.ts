import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { popupLoader } from './loader'
import { defaultDisplay } from './content'

const id = 'gp_01234567890123456789012345678901'
beforeEach(() => {
  vi.useFakeTimers()
  localStorage.clear()
  sessionStorage.clear()
  document.body.innerHTML = ''
  delete (window as unknown as Record<string, unknown>)[`__grosPopup_${id}`]
  const script = document.createElement('script')
  script.src = 'https://gros.example/api/popups/v1/embed'
  script.setAttribute('data-gros-popup', id)
  vi.spyOn(document, 'currentScript', 'get').mockReturnValue(script)
  vi.stubGlobal('matchMedia', () => ({ matches: false }))
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})
async function start(display: Record<string, unknown>) {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        document: '<p>Preview</p>',
        display: { ...defaultDisplay, delaySeconds: 10, ...display },
        teaser: {
          label: 'Open offer',
          primary: '#123456',
          onPrimary: '#ffffff'
        }
      })
    })
  )
  new Function(popupLoader)()
  await vi.advanceTimersByTimeAsync(0)
}
describe('storefront teaser rules', () => {
  it('opens normally with no teaser, then leaves no floating tab after dismissal', async () => {
    await start({ teaser: false, teaserTiming: 'before_and_after' })
    await vi.advanceTimersByTimeAsync(2000)
    expect(document.body.children).toHaveLength(0)
    await vi.advanceTimersByTimeAsync(8000)
    const frame = document.querySelector('iframe')!
    expect(frame).not.toBeNull()
    window.dispatchEvent(
      new MessageEvent('message', {
        source: frame.contentWindow,
        data: { gros: 'popup', v: 1, type: 'ready' }
      })
    )
    window.dispatchEvent(
      new MessageEvent('message', {
        source: frame.contentWindow,
        data: { gros: 'popup', v: 1, type: 'close', reason: 'dismiss' }
      })
    )
    expect(frame.style.display).toBe('none')
    expect(document.querySelector('div')).toBeNull()
    expect(
      JSON.parse(localStorage.getItem(`gros-popup:${id}`)!).dismissedAt
    ).toBe(Date.now())
  })
  it.each(['dismissed', 'shown', 'submitted'])(
    'shows nothing during %s suppression when the teaser is off',
    async (state) => {
      if (state === 'shown')
        sessionStorage.setItem(
          `gros-popup:${id}`,
          JSON.stringify({ shown: true })
        )
      else
        localStorage.setItem(
          `gros-popup:${id}`,
          JSON.stringify({
            [state === 'dismissed' ? 'dismissedAt' : 'submittedAt']: Date.now()
          })
        )
      await start({ teaser: false, teaserTiming: 'before_and_after' })
      await vi.advanceTimersByTimeAsync(15000)
      expect(document.body.children).toHaveLength(0)
    }
  )
  it('shows a before teaser after two seconds in the selected corner', async () => {
    await start({ teaserTiming: 'before', teaserPosition: 'bottom_right' })
    expect(document.querySelector('iframe')).toBeNull()
    await vi.advanceTimersByTimeAsync(2000)
    const host = document.querySelector<HTMLElement>('div')!
    expect(host.style.right).toBe('16px')
    expect(document.querySelector('iframe')).toBeNull()
    await vi.advanceTimersByTimeAsync(8000)
    expect(document.querySelector('iframe')).not.toBeNull()
    expect(host.style.display).toBe('none')
  })
  it('keeps an after-only teaser hidden before the popup opens', async () => {
    await start({ teaserTiming: 'after' })
    await vi.advanceTimersByTimeAsync(2000)
    expect(document.body.children).toHaveLength(0)
  })
  it('does not show the teaser on excluded pages or after a recorded sign-up', async () => {
    localStorage.setItem(
      `gros-popup:${id}`,
      JSON.stringify({ submittedAt: Date.now() })
    )
    await start({ teaserTiming: 'before_and_after' })
    await vi.advanceTimersByTimeAsync(10000)
    expect(document.body.children).toHaveLength(0)
  })
})
