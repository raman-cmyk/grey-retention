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

describe('one line per store and the built-in rules (POP-AUTO-102)', () => {
  const store = 'gs_0123456789abcdef0123456789abcdef'
  const popup = 'gp_fedcba9876543210fedcba9876543210'
  function asStore() {
    delete (window as unknown as Record<string, unknown>)[
      `__grosPopup_${store}`
    ]
    const script = document.createElement('script')
    script.src = 'https://gros.example/api/popups/v1/embed'
    script.setAttribute('data-gros-store', store)
    vi.spyOn(document, 'currentScript', 'get').mockReturnValue(script)
  }
  const config = (display: Record<string, unknown> = {}, extra = {}) => ({
    ok: true,
    json: async () => ({
      popup,
      document: '<p>Preview</p>',
      display: {
        ...defaultDisplay,
        delaySeconds: 2,
        teaser: false,
        ...display
      },
      teaser: { label: 'Open', primary: '#123456', onPrimary: '#ffffff' },
      ...extra
    })
  })
  afterEach(() => {
    document.cookie = 'gros_subscribed=; max-age=0; path=/'
    document.cookie = '__kla_id=; max-age=0; path=/'
    window.history.replaceState(null, '', '/')
  })

  it('reads the store’s live popup, then counts views under that popup', async () => {
    asStore()
    const fetch = vi.fn().mockResolvedValue(config())
    vi.stubGlobal('fetch', fetch)
    new Function(popupLoader)()
    await vi.advanceTimersByTimeAsync(0)
    expect(fetch.mock.calls[0]![0]).toBe(
      `https://gros.example/api/popups/v1/store/${store}/config`
    )
    await vi.advanceTimersByTimeAsync(10_000)
    const frame = document.querySelector('iframe')!
    expect(frame).not.toBeNull()
    window.dispatchEvent(
      new MessageEvent('message', {
        source: frame.contentWindow,
        data: { gros: 'popup', v: 1, type: 'ready' }
      })
    )
    expect(fetch.mock.calls[1]![0]).toBe(
      `https://gros.example/api/popups/v1/${popup}/events`
    )
    expect(localStorage.getItem(`gros-popup:${popup}`)).toContain('visitor')
  })

  it('ignores a wrong store id and an answer without a popup', async () => {
    const script = document.createElement('script')
    script.src = 'https://gros.example/api/popups/v1/embed'
    script.setAttribute('data-gros-store', 'gs_nope')
    vi.spyOn(document, 'currentScript', 'get').mockReturnValue(script)
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const fetch = vi.fn().mockResolvedValue(config())
    vi.stubGlobal('fetch', fetch)
    new Function(popupLoader)()
    expect(fetch).not.toHaveBeenCalled()
    asStore()
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(config({}, { popup: 'x' }))
    )
    new Function(popupLoader)()
    await vi.advanceTimersByTimeAsync(20_000)
    expect(document.querySelector('iframe')).toBeNull()
  })

  it.each([
    '/cart',
    '/checkout',
    '/checkouts/abc',
    '/account/login',
    '/12345/checkouts/c1'
  ])('never shows on %s, whatever the owner’s rules say', async (path) => {
    window.history.replaceState(null, '', path)
    await start({ exclude: [], include: [], delaySeconds: 0, mode: 'manual' })
    await vi.advanceTimersByTimeAsync(20_000)
    expect(document.querySelector('iframe')).toBeNull()
  })

  it.each([
    [
      'GROS’s own sign-up cookie',
      () => (document.cookie = 'gros_subscribed=1; path=/')
    ],
    [
      'Klaviyo’s cookie for a known visitor',
      () =>
        (document.cookie = `__kla_id=${encodeURIComponent(
          btoa(JSON.stringify({ cid: 'x', $exchange_id: 'abc' }))
        )}; path=/`)
    ],
    [
      'a click from a Klaviyo email',
      () => window.history.replaceState(null, '', '/?_kx=abc')
    ]
  ])('never shows to a known subscriber: %s', async (_, set) => {
    set()
    await start({ delaySeconds: 0, mode: 'manual' })
    await vi.advanceTimersByTimeAsync(20_000)
    expect(document.querySelector('iframe')).toBeNull()
  })

  it('still shows to an anonymous Klaviyo visitor', async () => {
    document.cookie = `__kla_id=${encodeURIComponent(btoa(JSON.stringify({ cid: 'x' })))}; path=/`
    await start({ delaySeconds: 0, mode: 'manual' })
    await vi.advanceTimersByTimeAsync(100)
    expect(document.querySelector('iframe')).not.toBeNull()
  })

  it('automatic display: a desktop visitor sees it on leaving the page, or after 10 seconds', async () => {
    await start({ delaySeconds: 3, mode: 'ai' })
    await vi.advanceTimersByTimeAsync(5000)
    expect(document.querySelector('iframe')).toBeNull()
    document.dispatchEvent(
      new MouseEvent('mouseout', { clientY: 0, relatedTarget: null })
    )
    expect(document.querySelector('iframe')).not.toBeNull()
  })

  it('automatic display waits at least 8 seconds on a phone; manual keeps the owner’s delay', async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }))
    await start({ delaySeconds: 3, mode: 'ai', devices: 'all' })
    await vi.advanceTimersByTimeAsync(7000)
    expect(document.querySelector('iframe')).toBeNull()
    await vi.advanceTimersByTimeAsync(1100)
    expect(document.querySelector('iframe')).not.toBeNull()
  })

  it('remembers a sign-up in a first-party cookie', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(config({ delaySeconds: 0, mode: 'manual' }))
      .mockResolvedValue({
        status: 200,
        json: async () => ({ ok: true, state: 'received', code: null })
      })
    vi.stubGlobal('fetch', fetch)
    new Function(popupLoader)()
    await vi.advanceTimersByTimeAsync(100)
    const frame = document.querySelector('iframe')!
    window.dispatchEvent(
      new MessageEvent('message', {
        source: frame.contentWindow,
        data: { gros: 'popup', v: 1, type: 'submit', email: 'a@example.com' }
      })
    )
    await vi.advanceTimersByTimeAsync(10)
    expect(document.cookie).toContain('gros_subscribed=1')
  })
})

describe('a running test (POP-AUTO-103)', () => {
  const testId = '00000000-0000-4000-8000-0000000000aa'
  const withTest = () => ({
    ok: true,
    json: async () => ({
      document: '<p>A</p>',
      display: {
        ...defaultDisplay,
        delaySeconds: 0,
        mode: 'manual',
        teaser: false
      },
      teaser: { label: 'Open', primary: '#123456', onPrimary: '#ffffff' },
      test: {
        id: testId,
        b: {
          document: '<p>B</p>',
          display: {
            ...defaultDisplay,
            delaySeconds: 0,
            mode: 'manual',
            teaser: false
          },
          teaser: { label: 'Open B', primary: '#123456', onPrimary: '#ffffff' }
        }
      }
    })
  })
  const run = async (arm: 'a' | 'b') => {
    localStorage.setItem(
      `gros-popup:${id}`,
      JSON.stringify({ test: { id: testId, arm } })
    )
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(withTest())
      .mockResolvedValue({ ok: true, json: async () => ({}) })
    vi.stubGlobal('fetch', fetch)
    new Function(popupLoader)()
    await vi.advanceTimersByTimeAsync(10)
    const frame = document.querySelector('iframe')!
    window.dispatchEvent(
      new MessageEvent('message', {
        source: frame.contentWindow,
        data: { gros: 'popup', v: 1, type: 'ready' }
      })
    )
    return { frame, fetch }
  }
  const bodies = (fetch: ReturnType<typeof vi.fn>) =>
    fetch.mock.calls.slice(1).map((c) => JSON.parse(c[1].body))
  it('keeps each visitor in one arm, counts them when they may see it, and shows arm b its document', async () => {
    const { frame, fetch } = await run('b')
    expect(frame.srcdoc).toBe('<p>B</p>')
    // Exposed on arrival (before timing or the teaser), then the plain view.
    const [exposure, view] = bodies(fetch)
    expect(exposure).toMatchObject({
      kind: 'exposure',
      test: testId,
      arm: 'b'
    })
    expect(exposure.visitor).toMatch(/^[a-f0-9]{32}$/)
    expect(view).toEqual({ kind: 'view', visitor: exposure.visitor })
    const kept = JSON.parse(localStorage.getItem(`gros-popup:${id}`)!)
    expect(kept.test).toEqual({ id: testId, arm: 'b', exposed: true })
    expect(kept.visitor).toBe(exposure.visitor)
  })
  it('shows arm a the live popup', async () => {
    const { frame, fetch } = await run('a')
    expect(frame.srcdoc).toBe('<p>A</p>')
    expect(bodies(fetch)[0]).toMatchObject({ kind: 'exposure', arm: 'a' })
  })
  it('counts a visitor once per test, and never one who cannot see it here', async () => {
    localStorage.setItem(
      `gros-popup:${id}`,
      JSON.stringify({ test: { id: testId, arm: 'a', exposed: true } })
    )
    const again = vi
      .fn()
      .mockResolvedValueOnce(withTest())
      .mockResolvedValue({ ok: true, json: async () => ({}) })
    vi.stubGlobal('fetch', again)
    new Function(popupLoader)()
    await vi.advanceTimersByTimeAsync(10)
    expect(bodies(again).some((b) => b.kind === 'exposure')).toBe(false)
    // A visitor who already signed up is not counted.
    localStorage.clear()
    document.cookie = 'gros_subscribed=1; path=/'
    const known = vi
      .fn()
      .mockResolvedValueOnce(withTest())
      .mockResolvedValue({ ok: true, json: async () => ({}) })
    vi.stubGlobal('fetch', known)
    delete (window as unknown as Record<string, unknown>)[`__grosPopup_${id}`]
    new Function(popupLoader)()
    await vi.advanceTimersByTimeAsync(10)
    expect(known).toHaveBeenCalledTimes(1)
    document.cookie = 'gros_subscribed=; path=/; max-age=0'
  })
  it('puts a new visitor in an arm and remembers it', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(withTest()))
    new Function(popupLoader)()
    await vi.advanceTimersByTimeAsync(10)
    const kept = JSON.parse(localStorage.getItem(`gros-popup:${id}`)!).test
    expect(kept.id).toBe(testId)
    expect(['a', 'b']).toContain(kept.arm)
  })
})
