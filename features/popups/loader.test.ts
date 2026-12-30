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
  const withTest = (fresh = false) => ({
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
        ...(fresh ? { fresh } : {}),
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
  it('two offers: leaves out who already saw this popup, takes a new visitor, keeps them after', async () => {
    const arrive = async (state: Record<string, unknown>) => {
      localStorage.setItem(`gros-popup:${id}`, JSON.stringify(state))
      delete (window as unknown as Record<string, unknown>)[`__grosPopup_${id}`]
      const fetch = vi
        .fn()
        .mockResolvedValueOnce(withTest(true))
        .mockResolvedValue({ ok: true, json: async () => ({}) })
      vi.stubGlobal('fetch', fetch)
      new Function(popupLoader)()
      await vi.advanceTimersByTimeAsync(10)
      return JSON.parse(localStorage.getItem(`gros-popup:${id}`)!)
    }
    expect((await arrive({ seenAt: 1 })).test).toBeUndefined()
    document.querySelectorAll('iframe').forEach((f) => f.remove())
    sessionStorage.clear()
    expect((await arrive({ dismissedAt: 1 })).test).toBeUndefined()
    document.querySelectorAll('iframe').forEach((f) => f.remove())
    sessionStorage.clear()
    const fresh = await arrive({})
    expect(fresh.test.id).toBe(testId)
    // The popup opened, so another test of offers is not for them.
    expect(fresh.seenAt).toEqual(expect.any(Number))
    document.querySelectorAll('iframe').forEach((f) => f.remove())
    sessionStorage.clear()
    const back = await arrive({ ...fresh, test: { id: testId, arm: 'b' } })
    expect(back.test.arm).toBe('b')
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

/** POP-OFFER-202: the embed gives each shopper the offer for their group. */
describe('the offer for each shopper', () => {
  const body = (document: string, extra: object = {}) => ({
    ok: true,
    json: async () => ({
      document,
      display: { ...defaultDisplay, delaySeconds: 10, teaser: false },
      teaser: { label: document, primary: '#123456', onPrimary: '#ffffff' },
      ...extra
    })
  })
  const all = { leaving: {}, big_cart: { over: 80 }, bought: {} }
  const cart = (total: number, items = 1) => ({
    ok: true,
    json: async () => ({ total_price: total, item_count: items })
  })
  let asked: string[]
  let posts: Record<string, unknown>[]
  async function open(
    options: {
      cart?: unknown
      groups?: object
      leave?: boolean
      group?: unknown
    } = {}
  ) {
    asked = []
    posts = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: { body?: string }) => {
        if (init?.body) posts.push(JSON.parse(init.body))
        if (url === '/cart.js') return options.cart ?? cart(0, 0)
        const group = new URL(url).searchParams.get('group')
        if (group) {
          asked.push(group)
          return options.group ?? body(`for ${group}`)
        }
        return body('for new', { groups: options.groups ?? all })
      })
    )
    new Function(popupLoader)()
    await vi.advanceTimersByTimeAsync(0)
    if (options.leave)
      document.dispatchEvent(new MouseEvent('mouseout', { clientY: -1 }))
    else await vi.advanceTimersByTimeAsync(10_000)
    await vi.advanceTimersByTimeAsync(100)
    return document.querySelector('iframe')?.getAttribute('srcdoc')
  }
  const again = () => {
    document.body.innerHTML = ''
    document.documentElement.style.overflow = ''
    sessionStorage.clear()
    delete (window as unknown as Record<string, unknown>)[`__grosPopup_${id}`]
  }
  const w = window as unknown as Record<string, unknown>
  afterEach(() => {
    delete w.__st
    delete w.Shopify
  })

  it('gives a new visitor the usual one, without asking for another', async () => {
    expect(await open()).toBe('for new')
    expect(asked).toEqual([])
  })

  it('knows a big cart, in the store’s own currency', async () => {
    expect(await open({ cart: cart(8000) })).toBe('for big_cart')
    again()
    localStorage.clear()
    // 9000 at a rate of 1.25 is 72 in the store's own currency.
    w.Shopify = { currency: { active: 'CAD', rate: '1.25' } }
    expect(await open({ cart: cart(9000) })).toBe('for new')
  })

  it('knows a signed-in customer, before a big cart', async () => {
    w.__st = { cid: 123 }
    expect(await open({ cart: cart(20000) })).toBe('for bought')
  })

  it('knows a shopper about to leave with an empty cart only', async () => {
    expect(await open({ leave: true })).toBe('for leaving')
    again()
    localStorage.clear()
    expect(await open({ leave: true, cart: cart(1000) })).toBe('for new')
  })

  it('never earns a better one by closing the popup', async () => {
    expect(await open()).toBe('for new')
    again()
    expect(await open({ leave: true })).toBe('for new')
    // Once the popup may show again, a shopper can fit another group.
    again()
    await vi.advanceTimersByTimeAsync(400 * 86_400_000)
    expect(await open({ leave: true })).toBe('for leaving')
  })

  it('falls back to the usual popup when another cannot be loaded', async () => {
    expect(
      await open({ leave: true, group: { ok: false, json: async () => ({}) } })
    ).toBe('for new')
    again()
    localStorage.clear()
    // Not a Shopify store: no cart to read.
    expect(await open({ cart: { ok: false } })).toBe('for new')
  })

  it('signs up with the group whose popup was seen', async () => {
    await open({ leave: true })
    const frame = document.querySelector('iframe')!
    window.dispatchEvent(
      new MessageEvent('message', {
        source: frame.contentWindow,
        data: { gros: 'popup', v: 1, type: 'submit', email: 'a@b.co' }
      })
    )
    expect(posts.at(-1)).toMatchObject({ email: 'a@b.co', group: 'leaving' })
  })

  // POP-VISIT-301: the same offer in other words.
  const words = {
    returning: { words: true },
    bought: { words: true },
    leaving: { words: true }
  }
  const later = async (ms: number) => {
    again()
    await vi.advanceTimersByTimeAsync(ms)
  }

  it('knows a visitor who came back on another visit', async () => {
    expect(await open({ groups: words })).toBe('for new')
    // The next page, or a new tab of the same visit, is not coming back.
    await later(20 * 60_000)
    expect(await open({ groups: words })).toBe('for new')
    await later(20 * 60_000)
    expect(await open({ groups: words })).toBe('for new')
    // Also within the days an offer is kept: only words change.
    await later(2 * 86_400_000)
    expect(await open({ groups: words })).toBe('for returning')
    expect(asked).toEqual(['returning'])
  })

  it('says “before you go” only at that moment', async () => {
    expect(await open({ groups: words, leave: true })).toBe('for leaving')
    await later(60_000)
    expect(await open({ groups: words })).toBe('for new')
  })

  it('a customer or someone leaving comes before came back', async () => {
    localStorage.setItem('gros-visit', String(Date.now() - 86_400_000))
    w.__st = { cid: 123 }
    expect(await open({ groups: words })).toBe('for bought')
    again()
    delete w.__st
    localStorage.removeItem(`gros-popup:${id}`)
    expect(await open({ groups: words, leave: true })).toBe('for leaving')
  })

  it('words never stand before an offer', async () => {
    w.__st = { cid: 123 }
    const big = { ...words, big_cart: { over: 80 } }
    expect(await open({ groups: big, cart: cart(20000) })).toBe('for big_cart')
    again()
    localStorage.clear()
    const leaving = { ...words, leaving: {} }
    expect(await open({ groups: leaving, leave: true })).toBe('for leaving')
    // That offer is kept, whatever words would fit later.
    await later(2 * 86_400_000)
    expect(await open({ groups: leaving })).toBe('for leaving')
  })

  it('other words never open a popup on leaving against his own delay', async () => {
    const manual = { ...defaultDisplay, mode: 'manual', delaySeconds: 60 }
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => body('for new', { groups: words, display: manual }))
    )
    new Function(popupLoader)()
    await vi.advanceTimersByTimeAsync(0)
    document.dispatchEvent(new MouseEvent('mouseout', { clientY: -1 }))
    await vi.advanceTimersByTimeAsync(5000)
    expect(document.querySelector('iframe')).toBeNull()
  })

  describe('who sees it (POP-VISIT-302)', () => {
    const only = (...hideFrom: string[]) => {
      vi.stubGlobal(
        'fetch',
        vi.fn(async () =>
          body('shown', {
            display: { ...defaultDisplay, delaySeconds: 10, hideFrom }
          })
        )
      )
      new Function(popupLoader)()
    }
    const wait = async (ms: number) => {
      await vi.advanceTimersByTimeAsync(ms)
      return !!document.querySelector('iframe')
    }
    const leave = () =>
      document.dispatchEvent(new MouseEvent('mouseout', { clientY: -1 }))
    const teaser = () => document.body.children.length > 0

    it('leaves out new visitors, and shows it to one who came back', async () => {
      only('new', 'leaving')
      expect(await wait(20_000)).toBe(false)
      leave()
      expect(await wait(100)).toBe(false)
      await later(86_400_000)
      only('new', 'leaving')
      expect(await wait(10_100)).toBe(true)
    })
    it('leaves out one who came back, and their teaser', async () => {
      localStorage.setItem('gros-visit', String(Date.now() - 86_400_000))
      localStorage.setItem(
        `gros-popup:${id}`,
        JSON.stringify({ dismissedAt: Date.now() })
      )
      only('returning')
      expect(await wait(20_000)).toBe(false)
      expect(teaser()).toBe(false)
    })
    it('never shows it to a customer who is left out, also on leaving', async () => {
      w.__st = { cid: 123 }
      only('bought')
      leave()
      expect(await wait(20_000)).toBe(false)
    })
    it.each(['new', 'returning'])(
      'never opens for one left out who leaves the page (%s)',
      async (who) => {
        if (who === 'returning')
          localStorage.setItem('gros-visit', String(Date.now() - 86_400_000))
        only(who)
        await wait(3000)
        leave()
        expect(await wait(20_000)).toBe(false)
      }
    )
    it('does not open on leaving when that is off', async () => {
      only('leaving')
      leave()
      expect(await wait(100)).toBe(false)
      expect(await wait(10_100)).toBe(true)
    })
  })
})
